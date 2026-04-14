import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, UpdateCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import { v4 as uuidv4 } from 'uuid';
import { ok, created, badRequest, unauthorized, notFound, serverError } from '../../shared/utils/response';
import { extractAuth } from '../../shared/middleware/auth';

const client = new DynamoDBClient({});
const ddb = DynamoDBDocumentClient.from(client);
const sns = new SNSClient({});

const CIRCLE_TABLE = process.env.CIRCLE_TABLE!;
const CONVERSATIONS_TABLE = process.env.CONVERSATIONS_TABLE!;
const NOTIF_TOPIC_ARN = process.env.NOTIF_TOPIC_ARN!;

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const auth = extractAuth(event);
    if (!auth) return unauthorized();

    const path = event.path;
    const method = event.httpMethod;

    if (method === 'POST' && path.endsWith('/invite')) return sendInvite(event, auth.userId);
    if (method === 'POST' && path.endsWith('/respond')) return respondToInvite(event, auth.userId);
    if (method === 'POST' && path.endsWith('/group')) return requestGroup(event, auth.userId);
    if (method === 'GET') return getCircle(event, auth.userId);

    return badRequest('Route not supported');
  } catch (err) {
    console.error(err);
    return serverError();
  }
};

// User A invites a friend/family member to meet User B (the match)
const sendInvite = async (event: APIGatewayProxyEvent, invitedByUserId: string) => {
  const body = JSON.parse(event.body || '{}');
  const { matchId, guestPhone, guestName, targetUserId } = body;
  if (!matchId || !targetUserId) return badRequest('matchId and targetUserId are required');

  const circleId = uuidv4();
  const now = new Date().toISOString();
  const guestUserId = uuidv4(); // pre-generate for invite link

  await ddb.send(new PutCommand({
    TableName: CIRCLE_TABLE,
    Item: {
      circleId,
      matchId,
      invitedByUserId,
      guestUserId,
      guestPhone,
      guestName,
      targetUserId,
      status: 'pending',
      invitedAt: now,
    },
  }));

  // Notify the match (targetUserId) that someone wants to introduce a guest
  await sns.send(new PublishCommand({
    TopicArn: NOTIF_TOPIC_ARN,
    Message: JSON.stringify({
      type: 'circle_invite_pending',
      targetUserId,
      invitedByUserId,
      circleId,
      guestName,
    }),
    Subject: 'circle_invite',
  }));

  return created({ circleId, guestUserId, inviteLink: `https://sparq.app/invite/${circleId}` });
};

// The match accepts or declines the guest introduction
const respondToInvite = async (event: APIGatewayProxyEvent, userId: string) => {
  const body = JSON.parse(event.body || '{}');
  const { circleId, accept } = body;
  if (!circleId || accept === undefined) return badRequest('circleId and accept are required');

  const now = new Date().toISOString();
  const status = accept ? 'accepted' : 'declined';

  await ddb.send(new UpdateCommand({
    TableName: CIRCLE_TABLE,
    Key: { circleId },
    UpdateExpression: 'SET #status = :status, respondedAt = :now',
    ExpressionAttributeNames: { '#status': 'status' },
    ExpressionAttributeValues: { ':status': status, ':now': now },
  }));

  if (accept) {
    // Create private 1:1 conversation between guest and the match
    const conversationId = uuidv4();
    const item = await ddb.send(new QueryCommand({
      TableName: CIRCLE_TABLE,
      KeyConditionExpression: 'circleId = :cid',
      ExpressionAttributeValues: { ':cid': circleId },
    }));
    const circle = item.Items?.[0];
    if (circle) {
      await ddb.send(new PutCommand({
        TableName: CONVERSATIONS_TABLE,
        Item: {
          conversationId,
          type: 'guest_private',
          matchId: circle.matchId,
          circleId,
          participantIds: [circle.guestUserId, userId],
          createdAt: now,
        },
      }));
    }
    return ok({ status, conversationId });
  }

  return ok({ status });
};

// Both matched users consent to open a group conversation
const requestGroup = async (event: APIGatewayProxyEvent, userId: string) => {
  const body = JSON.parse(event.body || '{}');
  const { matchId, consent } = body;
  if (!matchId) return badRequest('matchId is required');

  // Update consent flag for this user
  // In production: use a matches table field
  const consentField = `groupConsent_${userId}`;
  await ddb.send(new UpdateCommand({
    TableName: CONVERSATIONS_TABLE,
    Key: { matchId },
    UpdateExpression: `SET #cf = :consent`,
    ExpressionAttributeNames: { '#cf': consentField },
    ExpressionAttributeValues: { ':consent': consent },
  }));

  return ok({ matchId, consent });
};

const getCircle = async (event: APIGatewayProxyEvent, userId: string) => {
  const matchId = event.queryStringParameters?.matchId;
  if (!matchId) return badRequest('matchId is required');

  const result = await ddb.send(new QueryCommand({
    TableName: CIRCLE_TABLE,
    IndexName: 'matchId-index',
    KeyConditionExpression: 'matchId = :mid',
    ExpressionAttributeValues: { ':mid': matchId },
  }));

  return ok({ members: result.Items || [] });
};