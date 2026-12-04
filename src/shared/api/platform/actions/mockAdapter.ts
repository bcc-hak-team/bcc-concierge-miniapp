import type { IActionsBridge } from '../types';

const mockActionsBridge: IActionsBridge = {
  async makePhoneCall(number: string) {
    console.log('[mockActionsBridge] makePhoneCall:', number);
  },
  async openURL(url: string) {
    console.log('[mockActionsBridge] openURL:', url);
  }
};

export default mockActionsBridge;
