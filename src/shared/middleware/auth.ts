import { APIGatewayProxyEvent } from 'aws-lambda';

export interface AuthContext {
  userId: string;
  sub: string;
}

export const extractAuth = (event: APIGatewayProxyEvent): AuthContext | null => {
  try {
    // Cognito attaches authorizer context to requestContext
    const claims = (event.requestContext as any)?.authorizer?.claims;
    if (!claims) return null;
    return {
      userId: claims['custom:userId'] || claims.sub,
      sub: claims.sub,
    };
  } catch {
    return null;
  }
};