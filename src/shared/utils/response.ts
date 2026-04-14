const corsHeaders = () => ({
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
});

export const ok = <T>(body: T) => ({
  statusCode: 200,
  headers: corsHeaders(),
  body: JSON.stringify(body),
});

export const created = <T>(body: T) => ({
  statusCode: 201,
  headers: corsHeaders(),
  body: JSON.stringify(body),
});

export const badRequest = (message: string) => ({
  statusCode: 400,
  headers: corsHeaders(),
  body: JSON.stringify({ error: message }),
});

export const unauthorized = (message = 'Unauthorized') => ({
  statusCode: 401,
  headers: corsHeaders(),
  body: JSON.stringify({ error: message }),
});

export const notFound = (message = 'Not found') => ({
  statusCode: 404,
  headers: corsHeaders(),
  body: JSON.stringify({ error: message }),
});

export const serverError = (message = 'Internal server error') => ({
  statusCode: 500,
  headers: corsHeaders(),
  body: JSON.stringify({ error: message }),
});