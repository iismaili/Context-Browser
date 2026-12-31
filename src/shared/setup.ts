export const SETUP_ACTION = 'setup:action';
export const SETUP_STATE = 'setup:state';
export type SetupAction = 'start' | 'cancel' | 'close' | 'guide';
export type SetupState = {
  stage: 'check' | 'offer' | 'working' | 'ready' | 'error';
  items: { name: string; status: string; ready: boolean }[];
  message: string;
  done?: number;
  total?: number;
};
