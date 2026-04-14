import { S3Event } from 'aws-lambda';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';

const s3 = new S3Client({});
const PROCESSED_BUCKET = process.env.PROCESSED_BUCKET!;

export const handler = async (event: S3Event): Promise<void> => {
  for (const record of event.Records) {
    const bucket = record.s3.bucket.name;
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, ' '));
    try {
      const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const body = await obj.Body?.transformToByteArray();
      if (!body) continue;
      await s3.send(new PutObjectCommand({
        Bucket: PROCESSED_BUCKET, Key: key, Body: body,
        ContentType: obj.ContentType || 'application/octet-stream',
        CacheControl: 'max-age=31536000',
      }));
      console.log(`Processed: ${key}`);
    } catch (err) {
      console.error(`Failed to process ${key}:`, err);
    }
  }
};
