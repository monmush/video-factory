import { refusePaidFromOutside } from "./agent/outside-work";

export interface PaidQueue<Options> {
  queue: { submit(endpoint: string, options: Options): Promise<{ request_id: string }> };
}

export async function submitPaid<Options>(
  fal: PaidQueue<Options>,
  endpoint: string,
  options: Options,
): Promise<string> {
  refusePaidFromOutside();
  const { request_id: requestId } = await fal.queue.submit(endpoint, options);
  return requestId;
}
