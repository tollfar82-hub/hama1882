# Large-upload research notes

AWS documents that multipart upload needs a storage provider to support three server-authorized operations: create an upload, upload numbered parts, and complete or abort the upload. Interrupted parts can then be retransmitted independently, and each uploaded part requires its recorded ETag at completion. [AWS multipart overview](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)

The current project storage integration exposes only a short-lived single-object `PutObject` presign endpoint. A non-mutating capability probe found no available Forge multipart routes. Therefore, the immediate repair must stay within the available API: use direct-to-S3 bytes, serialize auxiliary uploads behind the main binary, detect sustained no-progress conditions, and retry a failed single-object request safely. A true resume-from-byte multipart protocol requires storage-service support for create/upload-part/complete endpoints.
