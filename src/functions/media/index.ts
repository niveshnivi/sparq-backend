import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { v4 as uuidv4 } from 'uuid';
import { ok, badRequest, unauthorized, serverError } from '../../shared/utils/response';
import { extractAuth } from '../../shared/middleware/auth';

const s3 = new S3Client({});
const RAW_BUCKET = process.env.RAW_MEDIA_BUCKET!;
const CDN_BASE = process.env.CDN_BASE_URL!;

const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const auth = extractAuth(event);
    if (!auth) return unauthorized();

    const body = JSON.parse(event.body || '{}');
    const { contentType, purpose } = body;

    if (!contentType || !ALLOWED_TYPES[contentType]) {
      return badRequest(`Unsupported content type. Allowed: ${Object.keys(ALLOWED_TYPES).join(', ')}`);
    }

    const ext = ALLOWED_TYPES[contentType];
    const mediaId = uuidv4();
    const key = `uploads/${auth.userId}/${purpose || 'general'}/${mediaId}.${ext}`;

    const command = new PutObjectCommand({
      Bucket: RAW_BUCKET,
      Key: key,
      ContentType: contentType,
      Metadata: { userId: auth.userId, purpose: purpose || 'general' },
    });

    const presignedUrl = await getSignedUrl(s3, command, { expiresIn: 300 }); // 5 min

    return ok({
      mediaId,
      uploadUrl: presignedUrl,
      finalUrl: `${CDN_BASE}/${key}`, // available after processing
    });
  } catch (err) {
    console.error(err);
    return serverError();
  }
};