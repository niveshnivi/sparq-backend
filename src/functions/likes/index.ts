import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import { v4 as uuidv4 } from 'uuid';
import { ok, created, badRequest, unauthorized, serverError } from '../../shared/utils/response';
import { extractAuth } from '../../shared/middleware/auth';

const client = new DynamoDBClient({});
const ddb = DynamoDBDocumentClient.from(client);
const sns = new SNSClient({});

const LIKES_TABLE = process.env.LIKES_TABLE!;
const MATCHES_TABLE = process.env.MATCHES_TABLE!;
const CONVERSATIONS_TABLE = process.env.CONVERSATIONS_TABLE!;
const MATCH_TOPIC_ARN = process.env.MATCH_TOPIC_ARN!;

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const auth = extractAuth(event);
    if (!auth) return unauthorized();

    const body = JSON.parse(event.body || '{}');
    const { toUserId } = body;
    if (!toUserId) return badRequest('toUserId is required');
    if (toUserId === auth.userId) return badRequest('Cannot like yourself');

    const now = new Date().toISOString();

    // Save the like
    await ddb.send(new PutCommand({
      TableName: LIKES_TABLE,
      Item: { fromUserId: auth.userId, toUserId, createdAt: now },
    }));

    // Check for mutual like
    const existing = await ddb.send(new GetCommand({
      TableName: LIKES_TABLE,
      Key: { fromUserId: toUserId, toUserId: auth.userId },
    }));

    if (existing.Item) {
      // It's a match!
      const matchId = uuidv4();
      const conversationId = uuidv4();

      await ddb.send(new PutCommand({
        TableName: MATCHES_TABLE,
        Item: {
          matchId,
          userAId: auth.userId,
          userBId: toUserId,
          matchedAt: now,
          status: 'active',
        },
      }));

      // Create default 1:1 conversation
      await ddb.send(new PutCommand({
        TableName: CONVERSATIONS_TABLE,
        Item: {
          conversationId,
          type: 'match',
          matchId,
          participantIds: [auth.userId, toUserId],
          createdAt: now,
        },
      }));

      // Notify both users via SNS → APNs
      await sns.send(new PublishCommand({
        TopicArn: MATCH_TOPIC_ARN,
        Message: JSON.stringify({ matchId, userAId: auth.userId, userBId: toUserId }),
        Subject: 'new_match',
      }));

      return created({ matched: true, matchId, conversationId });
    }

    return ok({ matched: false });
  } catch (err) {
    console.error(err);
    return serverError();
  }
};