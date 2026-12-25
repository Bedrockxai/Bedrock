import * as z from 'zod/mini';
import { ApiError, ErrorCode } from '../api/errors';
import { sendToExtension } from '../messaging/send';

const Problem = z.catch(ErrorCode, 'UNKNOWN');

/** How the panel gets a token. The background keeps them and renews them. */
export async function askForToken(refused?: string): Promise<string | null> {
  const { token, problem } = await sendToExtension({ type: 'panel/getToken', ...(refused === undefined ? {} : { refused }) });
  if (problem !== undefined) throw new ApiError(Problem.parse(problem));
  return token;
}
