import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ok, unauthorized, serverError } from '../../shared/utils/response';
import { extractAuth } from '../../shared/middleware/auth';

const client = new DynamoDBClient({});
const ddb = DynamoDBDocumentClient.from(client);
const USERS_TABLE = process.env.USERS_TABLE!;
const LIKES_TABLE = process.env.LIKES_TABLE!;
const COVERS_TABLE = process.env.COVERS_TABLE!;

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const auth = extractAuth(event);
    if (!auth) return unauthorized();

    const lat = parseFloat(event.queryStringParameters?.lat || '0');
    const lon = parseFloat(event.queryStringParameters?.lon || '0');
    const limit = parseInt(event.queryStringParameters?.limit || '20');
    const cursor = event.queryStringParameters?.cursor;

    // Get users the current user has already liked (to exclude from feed)
    const likedResult = await ddb.send(new QueryCommand({
      TableName: LIKES_TABLE,
      KeyConditionExpression: 'fromUserId = :uid',
      ExpressionAttributeValues: { ':uid': auth.userId },
    }));
    const likedUserIds = new Set((likedResult.Items || []).map((i) => i.toUserId));
    likedUserIds.add(auth.userId); // exclude self

    // Fetch active daters (location-based GSI in production — using scan for now)
    const usersResult = await ddb.send(new ScanCommand({
      TableName: USERS_TABLE,
      FilterExpression: '#mode = :active AND #role = :dater',
      ExpressionAttributeNames: { '#mode': 'mode', '#role': 'role' },
      ExpressionAttributeValues: { ':active': 'active', ':dater': 'dater' },
      Limit: limit * 3, // over-fetch to account for filtering
    }));

    const eligible = (usersResult.Items || [])
      .filter((u) => !likedUserIds.has(u.userId))
      .slice(0, limit);

    // Fetch covers for each user
    const feed = await Promise.all(
      eligible.map(async (user) => {
        const coverResult = await ddb.send(new QueryCommand({
          TableName: COVERS_TABLE,
          KeyConditionExpression: 'userId = :uid',
          ExpressionAttributeValues: { ':uid': user.userId },
        }));
        return {
          userId: user.userId,
          name: user.name,
          age: user.age,
          vibeTags: user.vibeTags,
          coverItems: (coverResult.Items || []).sort((a, b) => a.order - b.order),
        };
      })
    );

    return ok({ feed, hasMore: eligible.length === limit });
  } catch (err) {
    console.error(err);
    return serverError();
  }
};