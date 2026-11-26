export type PaymentMethod = "paypal" | "yape" | "binance";
export type PaymentStatus = "pending" | "review" | "rejected" | "verified";
export type Payment = {
  id: string;
  method: PaymentMethod;
  status: PaymentStatus;
  song: string;
  artist: string;
  checkout?: string;
};

export const receiptPartSize = 512 * 1024;
export const maxReceiptSize = 10 * 1024 * 1024;
export const binanceRequest = "https://app.binance.com/uni-qr/request-to-pay?billOrderId=467863468529475584&billType=request_a_payment";
export const solanaAddress = "E9xzphHcUeh5KZjHFhgEZsbxLL6jfNfq5eyyCXjX4zKe";
