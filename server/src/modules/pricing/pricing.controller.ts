import type { Request, Response } from 'express';
import { getQuote } from './pricing.service';

export async function quote(req: Request, res: Response) {
  const result = await getQuote(req.body);
  res.json({ success: true, data: { quote: result } });
}
