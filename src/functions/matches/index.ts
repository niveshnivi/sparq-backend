import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, QueryCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import { ok, unauthorized, serverError } from '../../shared/utils/response';
import { extractAuth } from '../../shared/middleware/auth';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const MATCHES_TABLE = process.env.MATCHES_TABLE!;
const USERS_TABLE   = process.env.USERS_TABLE!;
const COVERS_TABLE  = process.env.COVERS_TABLE!;
const PHOTOS_TABLE  = process.env.PHOTOS_TABLE!;

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const auth = extractAuth(event);
    if (!auth) return unauthorized();

    const [asA, asB] = await Promise.all([
      ddb.send(new QueryCommand({
        TableName: MATCHES_TABLE, IndexName: 'userAId-index',
        KeyConditionExpression: 'userAId = :uid',
        ExpressionAttributeValues: { ':uid': auth.userId },
      })),
      ddb.send(new QueryCommand({
        TableName: MATCHES_TABLE, IndexName: 'userBId-index',
        KeyConditionExpression: 'userBId = :uid',
        ExpressionAttributeValues: { ':uid': auth.userId },
      })),
    ]);

    const matches = [...(asA.Items || []), ...(asB.Items || [])];

    const enriched = await Promise.all(matches.map(async (m) => {
      const otherId = m.userAId === auth.userId ? m.userBId : m.userAId;
      const [user, covers, photos] = await Promise.all([
        ddb.send(new GetCommand({ TableName: USERS_TABLE, Key: { userId: otherId } })),
        ddb.send(new QueryCommand({ TableName: COVERS_TABLE, KeyConditionExpression: 'userId = :uid', ExpressionAttributeValues: { ':uid': otherId } })),
        ddb.send(new QueryCommand({ TableName: PHOTOS_TABLE, KeyConditionExpression: 'userId = :uid', ExpressionAttributeValues: { ':uid': otherId } })),
      ]);
      return { ...m, otherUser: user.Item, coverItems: covers.Items || [], photos: photos.Items || [] };
    }));

    return ok({ matches: enriched });
  } catch (err) {
    console.error(err);
    return serverError();
  }
};