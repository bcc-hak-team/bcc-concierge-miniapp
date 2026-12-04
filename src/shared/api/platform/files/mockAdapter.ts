import type { IFilesBridge } from '../types';

const mockFilesBridge: IFilesBridge = {
  async downloadAndOpen(url: string) {
    console.log('[mockFilesBridge] downloadAndOpen:', url);
    // В моке просто логируем; на устройстве — my.downloadFile + my.openDocument.
  }
};

export default mockFilesBridge;
