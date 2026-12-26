import { contextBridge } from 'electron';

export interface DesktopBridgeInfo {
  isElectron: true;
  platform: NodeJS.Platform;
}

const bridgeInfo: DesktopBridgeInfo = {
  isElectron: true,
  platform: process.platform,
};

contextBridge.exposeInMainWorld('cncDesktop', bridgeInfo);
