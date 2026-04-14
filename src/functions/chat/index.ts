import { APIGatewayProxyEvent, APIGatewayProxyResult, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, DeleteCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { v4 as uuidv4 } from 'uuid';

const client = new DynamoDBClient({});
const ddb = DynamoDBDocumentClient.from(client);

const CONNECTIONS_TABLE = process.env.CONNECTIONS_TABLE!;
const MESSAGES_TABLE = process.env.MESSAGES_TABLE!;

const getApiClient = (domainName: string, stage: string) =>
  new ApiGatewayManagementApiClient({ endpoint: `https://${domainName}/${stage}` });

export const handler = async (event: any): Promise<APIGatewayProxyResult> => {
  const { routeKey, connectionId, domainName, stage } = event.requestContext;

  try {
    if (routeKey === '$connect') return onConnect(connectionId, event);
    if (routeKey === '$disconnect') return onDisconnect(connectionId);
    if (routeKey === 'sendMessage') return onSendMessage(event, connectionId, domainName, stage);
    if (routeKey === 'typing') return onTyping(event, connectionId, domainName, stage);

    return { statusCode: 400, body: 'Unknown route' };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: 'Internal error' };
  }
};

const onConnect = async (connectionId: string, event: any) => {
  const userId = event.queryStringParameters?.userId;
  const conversationId = event.queryStringParameters?.conversationId;

  await ddb.send(new PutCommand({
    TableName: CONNECTIONS_TABLE,
    Item: {
      connectionId,
      userId,
      conversationId,
      connectedAt: new Date().toISOString(),
      ttl: Math.floor(Date.now() / 1000) + 86400, // 24hr TTL
    },
  }));

  return { statusCode: 200, body: 'Connected' };
};

const onDisconnect = async (connectionId: string) => {
  await ddb.send(new DeleteCommand({
    TableName: CONNECTIONS_TABLE,
    Key: { connectionId },
  }));
  return { statusCode: 200, body: 'Disconnected' };
};

const onSendMessage = async (event: any, senderConnectionId: string, domainName: string, stage: string) => {
  const body = JSON.parse(event.body || '{}');
  const { conversationId, content, type = 'text' } = body;

  if (!conversationId || !content) return { statusCode: 400, body: 'conversationId and content required' };

  // Get sender's userId from connection
  const connResult = await ddb.send(new QueryCommand({
    TableName: CONNECTIONS_TABLE,
    KeyConditionExpression: 'connectionId = :cid',
    ExpressionAttributeValues: { ':cid': senderConnectionId },
  }));
  const sender = connResult.Items?.[0];
  if (!sender) return { statusCode: 401, body: 'Unauthorized' };

  const message = {
    messageId: uuidv4(),
    conversationId,
    senderId: sender.userId,
    content,
    type,
    sentAt: new Date().toISOString(),
    readBy: [sender.userId],
  };

  // Persist message
  await ddb.send(new PutCommand({ TableName: MESSAGES_TABLE, Item: message }));

  // Broadcast to all connections in this conversation
  const connections = await ddb.send(new QueryCommand({
    TableName: CONNECTIONS_TABLE,
    IndexName: 'conversationId-index',
    KeyConditionExpression: 'conversationId = :cid',
    ExpressionAttributeValues: { ':cid': conversationId },
  }));

  const apiClient = getApiClient(domainName, stage);
  const sends = (connections.Items || [])
    .filter((c) => c.connectionId !== senderConnectionId)
    .map((c) =>
      apiClient.send(new PostToConnectionCommand({
        ConnectionId: c.connectionId,
        Data: Buffer.from(JSON.stringify({ type: 'message', data: message })),
      })).catch(() => {/* stale connection — ignore */})
    );

  await Promise.all(sends);
  return { statusCode: 200, body: JSON.stringify(message) };
};

const onTyping = async (event: any, senderConnectionId: string, domainName: string, stage: string) => {
  const body = JSON.parse(event.body || '{}');
  const { conversationId, isTyping } = body;

  const connResult = await ddb.send(new QueryCommand({
    TableName: CONNECTIONS_TABLE,
    KeyConditionExpression: 'connectionId = :cid',
    ExpressionAttributeValues: { ':cid': senderConnectionId },
  }));
  const sender = connResult.Items?.[0];
  if (!sender) return { statusCode: 401, body: 'Unauthorized' };

  const connections = await ddb.send(new QueryCommand({
    TableName: CONNECTIONS_TABLE,
    IndexName: 'conversationId-index',
    KeyConditionExpression: 'conversationId = :cid',
    ExpressionAttributeValues: { ':cid': conversationId },
  }));

  const apiClient = getApiClient(domainName, stage);
  const sends = (connections.Items || [])
    .filter((c) => c.connectionId !== senderConnectionId)
    .map((c) =>
      apiClient.send(new PostToConnectionCommand({
        ConnectionId: c.connectionId,
        Data: Buffer.from(JSON.stringify({ type: 'typing', userId: sender.userId, isTyping })),
      })).catch(() => {})
    );

  await Promise.all(sends);
  return { statusCode: 200, body: 'ok' };
};