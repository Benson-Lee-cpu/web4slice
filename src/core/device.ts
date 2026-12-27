export type PhoneEnv = { uaMobile?: boolean; coarse: boolean; screenMin: number };
export const isPhone = (e: PhoneEnv) => e.uaMobile === true || (e.coarse && e.screenMin < 768);
