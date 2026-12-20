import assert from 'node:assert/strict';

const { resolveStorageFileReference } = await import('../src/services/appwriteStorage.ts');

assert.deepEqual(
  resolveStorageFileReference(
    'https://nyc.cloud.appwrite.io/v1/storage/buckets/fixnow_attachments/files/old-cnic/view?project=fixnow',
    'cnic'
  ),
  { bucketId: 'fixnow_attachments', fileId: 'old-cnic' }
);

assert.deepEqual(
  resolveStorageFileReference(
    'https://nyc.cloud.appwrite.io/v1/storage/buckets/fixnow_verification_documents/files/new-cnic/preview?project=fixnow',
    'cnic'
  ),
  { bucketId: 'fixnow_verification_documents', fileId: 'new-cnic' }
);

assert.deepEqual(
  resolveStorageFileReference(
    'https://nyc.cloud.appwrite.io/v1/storage/files/legacy-file/download?project=fixnow',
    'cnic'
  ),
  { bucketId: 'fixnow_verification_documents', fileId: 'legacy-file' }
);

assert.equal(resolveStorageFileReference('https://example.com/not-an-appwrite-file', 'cnic'), null);

console.log('Appwrite Storage bucket routing and legacy file URL checks passed.');
