// Shared limits for both EPUB workspaces. These are bounds, not a memory guarantee.
export const MAX_EPUB_FILE_BYTES=1024*1024*1024;
export const MAX_EPUB_UNCOMPRESSED_BYTES=2*1024*1024*1024;

export function assertEpubFileSize(size){
  if(size>MAX_EPUB_FILE_BYTES)throw Error('EPUB 超過目前 1 GB 的上傳處理上限；請先縮小檔案或拆分書籍。');
}

export function assertEpubExpandedSize(size){
  if(size>MAX_EPUB_UNCOMPRESSED_BYTES)throw Error('EPUB 解壓後超過目前 2 GB 的資料處理上限；請先縮小檔案或拆分書籍。');
}
