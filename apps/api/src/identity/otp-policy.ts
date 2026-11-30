export const OTP_POLICY = {
  digits: 6,
  validMinutes: 5,
  maxAttempts: 5,
  spacingSeconds: 60,
  perNumberHour: 5,
  perNumberDay: 10,
  perNetworkHour: 20,
  failedCodesForPause: 3,
  pauseMinutes: 15,
} as const;
