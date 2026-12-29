import type { SessionToolContext } from '../context.ts';
import type { ToolResult } from '../types.ts';
import { successResponse, errorResponse } from '../response.ts';

export interface SendAgentMessageArgs {
  sessionId: string;
  message: string;
  attachments?: Array<{ path: string; name?: string }>;
}

export async function handleSendAgentMessage(
  ctx: Pick<SessionToolContext, 'sessionId' | 'getSessionInfo' | 'sendAgentMessage'>,
  args: SendAgentMessageArgs
): Promise<ToolResult> {
  if (!ctx.sendAgentMessage) {
    return errorResponse('send_agent_message is not available in this context.');
  }

  if (!args.sessionId?.trim()) {
    return errorResponse('sessionId is required.');
  }

  if (!args.message?.trim()) {
    return errorResponse('message is required.');
  }

  // Prevent self-send (would create a recursive loop)
  if (args.sessionId === ctx.sessionId) {
    return errorResponse('Cannot send a message to your own session. Use a different sessionId.');
  }

  try {
    // Build sender envelope so the target session knows who sent the message
    const senderName = ctx.getSessionInfo?.()?.name ?? ctx.sessionId;
    const wrappedMessage = [
      `[Message from session "${ctx.sessionId}" (${senderName})]`,
      `If a reply is useful, use send_agent_message with sessionId "${ctx.sessionId}".`,
      '',
      '---',
      '',
      args.message,
    ].join('\n');

    const result = await ctx.sendAgentMessage(args.sessionId, wrappedMessage, args.attachments);

    // Report the real delivery status instead of an unconditional "sent". This is what lets
    // the sender avoid guessing (e.g. never invent "the app restarted") — for actual task
    // status, call list_background_tasks. The call returns once the target has the message,
    // not after its turn (craft-agents-oss#1132), so the result is never the target's answer.
    if (result.delivery === 'queued') {
      return successResponse(
        `Message saved and queued for session ${args.sessionId}. Do not assume it was read.`
      );
    }

    const notAReply = 'This is not a reply. Reading is unconfirmed.';
    if (result.delivery === 'steered') {
      return successResponse(
        `Session ${args.sessionId} accepted the message for steering into the turn it is running. ${notAReply}`
      );
    }
    return successResponse(
      `Message delivered to session ${args.sessionId}. It started a turn to handle it. ${notAReply}`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return errorResponse(`Message delivery could not be confirmed. Do not automatically resend. ${message}`);
  }
}
