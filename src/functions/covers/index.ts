import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, QueryCommand, PutCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { v4 as uuidv4 } from 'uuid';
import { ok, created, badRequest, unauthorized, serverError } from '../../shared/utils/response';
import { extractAuth } from '../../shared/middleware/auth';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TABLE = process.env.COVERS_TABLE!;

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const auth = extractAuth(event);
    if (!auth) return unauthorized();

    if (event.httpMethod === 'GET') {
      const userId = event.queryStringParameters?.userId || auth.userId;
      const result = await ddb.send(new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'userId = :uid',
        ExpressionAttributeValues: { ':uid': userId },
      }));
      return ok({ items: (result.Items || []).sort((a, b) => a.order - b.order) });
    }

    if (event.httpMethod === 'POST') {
      const body = JSON.parse(event.body || '{}');
      const { type, content, order } = body;
      if (!type || !content) return badRequest('type and content are required');
      const item = {
        itemId: uuidv4(), userId: auth.userId, type, content,
        order: order || 0, createdAt: new Date().toISOString(),
      };
      await ddb.send(new PutCommand({ TableName: TABLE, Item: item }));
      return created(item);
    }

    if (event.httpMethod === 'DELETE') {
      const itemId = event.pathParameters?.itemId;
      if (!itemId) return badRequest('itemId required');
      await ddb.send(new DeleteCommand({ TableName: TABLE, Key: { userId: auth.userId, itemId } }));
      return ok({ deleted: true });
    }

    return badRequest('Method not supported');
  } catch (err) {
    console.error(err);
    return serverError();
  }
};