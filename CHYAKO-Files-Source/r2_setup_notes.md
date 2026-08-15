# Cloudflare R2 setup notes

The owner will create a private R2 bucket through **R2 Object Storage → Overview → Create bucket**. The later integration needs an S3-compatible endpoint, an Access Key ID, and a Secret Access Key from an R2 API token restricted to **Object Read & Write** on this bucket only.

Browser upload CORS must allow the published site origin `https://chyakofiles-w6azt2br.manus.space`, methods `GET`, `PUT`, `POST`, `HEAD`, and `DELETE`, the request headers used by presigned multipart uploads, and expose `ETag` for multipart completion.

References:

- https://developers.cloudflare.com/r2/get-started/s3/
- https://developers.cloudflare.com/r2/buckets/cors/
- https://developers.cloudflare.com/r2/api/tokens/
