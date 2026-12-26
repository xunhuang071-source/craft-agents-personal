import type { SessionToolContext } from '../context.ts';
import type { ToolResult } from '../types.ts';
import { successResponse, errorResponse } from '../response.ts';

export interface GetSessionInfoArgs {
  sessionId?: string;
  referenceQuery?: string;
  referenceFiles?: boolean;
  referenceOffset?: number;
}

export async function handleGetSessionInfo(
  ctx: SessionToolContext,
  args: GetSessionInfoArgs
): Promise<ToolResult> {
  if (!ctx.getSessionInfo) {
    return errorResponse('get_session_info is not available in this context.');
  }

  try {
    const info = args.referenceQuery === undefined && !args.referenceFiles ? ctx.getSessionInfo(args.sessionId)
      : ctx.readReference && args.sessionId
        ? await ctx.readReference(args.sessionId, args.referenceQuery ?? '', args.referenceOffset, args.referenceFiles)
        : ctx.getSessionInfo(args.sessionId, args.referenceQuery, args.referenceOffset);
    if (!info) {
      return errorResponse(`Session not found: ${args.sessionId ?? ctx.sessionId}`);
    }
    return successResponse(JSON.stringify(info, null, 2));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return errorResponse(`Failed to get session info: ${message}`);
  }
}
