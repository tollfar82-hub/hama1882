# Backblaze B2 deletion reference

The owner requested that deleting a CHYAKO Files card also permanently removes its B2 binary, cover, and preview assets.

Backblaze's official `b2_list_file_versions` documentation says an authorized key needs `listFiles`; it returns every version with a `fileName` and `fileId`, and supports a file-name prefix. The official `b2_delete_file_version` documentation says deleting a version requires the `deleteFiles` capability and permanently removes one file version. Therefore the implementation lists versions by the exact managed object name and deletes every matching version before removing the database card. This keeps the card when B2 cleanup fails, avoiding an orphaned object that the owner cannot delete from the application.

Sources:

- https://www.backblaze.com/apidocs/b2-list-file-versions
- https://www.backblaze.com/apidocs/b2-delete-file-version
- https://www.backblaze.com/docs/cloud-storage-file-versions
