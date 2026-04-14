import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { v4 as uuidv4 } from 'uuid';
import { ok, created, badRequest, notFound, unauthorized, serverError } from '../../shared/utils/response';
import { extractAuth } from '../../shared/middleware/auth';
import { User } from '../../types';

const client = new DynamoDBClient({});
const ddb = DynamoDBDocumentClient.from(client);
const TABLE = process.env.USERS_TABLE!;

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const method = event.httpMethod;
    const pathUserId = event.pathParameters?.userId;

    if (method === 'POST') return createUser(event);
    if (method === 'GET' && pathUserId) return getUser(event, pathUserId);
    if (method === 'PUT' && pathUserId) return updateUser(event, pathUserId);

    return badRequest('Method not supported');
  } catch (err) {
    console.error(err);
    return serverError();
  }
};

const createUser = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const body = JSON.parse(event.body || '{}');
  const { name, age, phone, appleId, vibeTags } = body;

  if (!name || !age) return badRequest('name and age are required');
  if (age < 18) return badRequest('Must be 18 or older');

  const userId = uuidv4();
  const now = new Date().toISOString();

  const user: User = {
    userId,
    name,
    age,
    phone,
    appleId,
    mode: 'active',
    role: 'dater',
    vibeTags: vibeTags || [],
    createdAt: now,
    updatedAt: now,
  };

  await ddb.send(new PutCommand({ TableName: TABLE, Item: user }));
  return created(user);
};

const getUser = async (event: APIGatewayProxyEvent, userId: string): Promise<APIGatewayProxyResult> => {
  const auth = extractAuth(event);
  if (!auth) return unauthorized();

  const result = await ddb.send(new GetCommand({ TableName: TABLE, Key: { userId } }));
  if (!result.Item) return notFound('User not found');

  // Hide private fields if not own profile
  const user = result.Item as User;
  if (auth.userId !== userId) {
    const { phone, appleId, location, ...publicUser } = user;
    return ok(publicUser);
  }

  return ok(user);
};

const updateUser = async (event: APIGatewayProxyEvent, userId: string): Promise<APIGatewayProxyResult> => {
  const auth = extractAuth(event);
  if (!auth || auth.userId !== userId) return unauthorized();

  const body = JSON.parse(event.body || '{}');
  const allowed = ['name', 'age', 'mode', 'vibeTags', 'location'];
  const updates: Record<string, any> = {};

  for (const key of allowed) {
    if (body[key] !== undefined) updates[key] = body[key];
  }

  if (updates.age && updates.age < 18) return badRequest('Must be 18 or older');

  updates.updatedAt = new Date().toISOString();

  const updateExpr = 'SET ' + Object.keys(updates).map((k, i) => `#k${i} = :v${i}`).join(', ');
  const exprNames = Object.fromEntries(Object.keys(updates).map((k, i) => [`#k${i}`, k]));
  const exprValues = Object.fromEntries(Object.keys(updates).map((k, i) => [`:v${i}`, updates[k]]));

  await ddb.send(new UpdateCommand({
    TableName: TABLE,
    Key: { userId },
    UpdateExpression: updateExpr,
    ExpressionAttributeNames: exprNames,
    ExpressionAttributeValues: exprValues,
  }));

  return ok({ userId, ...updates });
};