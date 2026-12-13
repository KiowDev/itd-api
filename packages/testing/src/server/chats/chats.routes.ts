import { HttpMethod } from '../../http/http.constants.js';
import type { MockRequest } from '../../http/request.types.js';
import { emptyResponse, jsonResponse } from '../../http/responses.utils.js';
import { MockDomainError } from '../shared/domain.errors.js';
import { positiveInt } from '../shared/numbers.utils.js';
import { attachmentIds, idList, objectBody } from '../shared/request.utils.js';
import type { MockRouteContext } from '../shared/route.types.js';
import { historyAround, historyBefore } from './chats.history.js';
import { heardMessages, markHeard, mediaBefore } from './chats.media.js';
import {
  chatHistory,
  chatMedia,
  chatSummary,
  editedMessage,
  forwardedMessages,
  messageReactions,
  sentMessage,
} from './chats.presenter.js';
import { REACTION_CATALOG } from './chats.reactions.js';
import {
  chatAction,
  content,
  flag,
  forwardInput,
  mediaCategory,
  messageInput,
  reactionInput,
  requiredField,
  requiredIds,
} from './chats.request.js';
import type { ChatView } from './chats.types.js';
import { chatActivity, requireMessage } from './chats.utils.js';

const MESSENGER = '/api/v1/messenger';
const CHATS = `${MESSENGER}/chats`;
const CHAT = `${CHATS}/:chatId`;
const MESSAGES = `${CHAT}/messages`;
const REACTIONS = `${MESSAGES}/:messageId/reactions`;

/** Маршруты мессенджера возвращают JSON без обёртки data. */
export function registerChatRoutes({ services, requireAuth, route }: MockRouteContext): void {
  const { chats, files } = services;
  const { events } = chats;
  const inChat = (handler: (view: ChatView, request: MockRequest) => Response) =>
    requireAuth((request, user) =>
      handler(chats.require(request.params.chatId ?? '', user.profile.id), request),
    );

  route(
    HttpMethod.Get,
    CHATS,
    requireAuth(({ query }, { profile }) => {
      const { page, nextBefore } = chats.list(
        profile.id,
        query.get('before'),
        positiveInt(query.get('limit'), 20),
      );
      return jsonResponse({
        chats: page.map((item) => chatSummary(item.view, item)),
        next_before: nextBefore,
        event_seq: events.sequence(profile.id),
      });
    }),
  );

  // Статический путь должен предшествовать /:chatId.
  route(
    HttpMethod.Get,
    `${CHATS}/unread`,
    requireAuth((_, { profile }) => {
      const { total, chatsWithUnread } = chats.unread(profile.id);
      return jsonResponse({
        total,
        chats_with_unread: chatsWithUnread,
        event_seq: events.sequence(profile.id),
      });
    }),
  );

  route(
    HttpMethod.Get,
    `${MESSENGER}/updates`,
    requireAuth(({ query }, { profile }) => {
      const since = Number(query.get('since'));
      if (!Number.isSafeInteger(since) || since < 0) {
        throw MockDomainError.validation('since должен быть целым неотрицательным числом');
      }
      return jsonResponse(events.updates(profile.id, since, positiveInt(query.get('limit'), 100)));
    }),
  );
  route(
    HttpMethod.Get,
    `${MESSENGER}/presence/:userId`,
    requireAuth(({ params }, viewer) =>
      jsonResponse({ online: events.online(params.userId ?? '', viewer) }),
    ),
  );
  route(
    HttpMethod.Post,
    `${MESSENGER}/presence`,
    requireAuth((request, viewer) => {
      const ids = requiredIds(objectBody(request), 'user_ids');
      return jsonResponse({
        presence: Object.fromEntries(ids.map((id) => [id, events.online(id, viewer)])),
      });
    }),
  );
  route(
    HttpMethod.Post,
    `${CHAT}/action`,
    inChat((view, request) => {
      const { action, progress } = chatAction(objectBody(request));
      chats.sendAction(view, action, progress);
      return emptyResponse();
    }),
  );

  route(
    HttpMethod.Post,
    `${CHATS}/dm`,
    requireAuth((request, { profile }) => {
      const { view, created } = chats.open(
        profile.id,
        requiredField(objectBody(request), 'target_user_id'),
      );
      return jsonResponse({ chat_id: view.chat.id, created });
    }),
  );
  route(
    HttpMethod.Get,
    CHAT,
    inChat((view) => jsonResponse(chatSummary(view))),
  );

  route(
    HttpMethod.Get,
    `${CHAT}/media`,
    inChat((view, { query }) => {
      const category = mediaCategory(query.get('category'));
      const page = mediaBefore(
        view,
        category,
        query.get('before'),
        positiveInt(query.get('limit'), 50),
      );
      return jsonResponse(chatMedia(page));
    }),
  );
  route(
    HttpMethod.Post,
    `${CHAT}/heard`,
    inChat((view, request) => {
      const ids = idList(objectBody(request), 'message_ids');
      return jsonResponse({ message_ids: heardMessages(view, ids) });
    }),
  );
  route(
    HttpMethod.Post,
    `${MESSAGES}/:messageId/heard`,
    inChat((view, { params }) => {
      markHeard(view, params.messageId ?? '');
      return emptyResponse();
    }),
  );
  route(
    HttpMethod.Post,
    `${CHAT}/file-links`,
    inChat((view, request) => {
      const links = chats.fileLinks(view, attachmentIds(objectBody(request).file_ids));
      return jsonResponse({ links });
    }),
  );

  route(
    HttpMethod.Get,
    MESSAGES,
    inChat((view, { query }) => {
      const page = historyBefore(view, query.get('before'), positiveInt(query.get('limit'), 50));
      return jsonResponse(chatHistory(view, page, events.sequence(view.self.userId)));
    }),
  );
  route(
    HttpMethod.Get,
    `${MESSAGES}/around/:messageId`,
    inChat((view, { query, params }) => {
      const page = historyAround(view, params.messageId ?? '', positiveInt(query.get('limit'), 40));
      return jsonResponse(chatHistory(view, page, events.sequence(view.self.userId)));
    }),
  );

  route(
    HttpMethod.Post,
    MESSAGES,
    inChat((view, request) => {
      const sent = chats.send(view, messageInput(objectBody(request), files));
      return jsonResponse(sentMessage(sent, events.sequence(view.self.userId)), {
        status: 201,
      });
    }),
  );
  route(
    HttpMethod.Post,
    `${MESSENGER}/users/:userId/messages`,
    requireAuth((request, { profile }) => {
      const input = messageInput(objectBody(request), files);
      if (input.replyToId) throw MockDomainError.validation('Для ответа укажите ID чата');
      const { view } = chats.open(profile.id, request.params.userId ?? '');
      const sent = chats.send(view, input);
      return jsonResponse(
        { ...sentMessage(sent, events.sequence(profile.id)), chat_id: view.chat.id },
        { status: 201 },
      );
    }),
  );
  route(
    HttpMethod.Patch,
    `${MESSAGES}/:messageId`,
    inChat((view, request) => {
      const message = chats.edit(
        view,
        request.params.messageId ?? '',
        content(objectBody(request), files),
      );
      return jsonResponse(editedMessage(message, events.sequence(view.self.userId)));
    }),
  );
  route(
    HttpMethod.Post,
    `${MESSAGES}/forward`,
    inChat((view, request) => {
      const result = chats.forward(view, forwardInput(objectBody(request)));
      return jsonResponse(forwardedMessages(result));
    }),
  );

  for (const [scope, everyone] of [
    ['me', false],
    ['all', true],
  ] as const) {
    route(
      HttpMethod.Post,
      `${MESSAGES}/delete-for-${scope}`,
      inChat((view, request) =>
        jsonResponse(
          chats.deleteMessages(view, requiredIds(objectBody(request), 'message_ids'), everyone),
        ),
      ),
    );
    route(
      HttpMethod.Post,
      `${CHAT}/clear-history${everyone ? '-all' : ''}`,
      inChat((view) => {
        chats.clear(view, everyone);
        return jsonResponse({ event_seq: events.sequence(view.self.userId) });
      }),
    );
  }
  route(
    HttpMethod.Post,
    `${CHAT}/delete`,
    inChat((view, request) => {
      chats.clear(view, flag(objectBody(request), 'for_everyone'), true);
      return jsonResponse({ event_seq: events.sequence(view.self.userId) });
    }),
  );

  route(
    HttpMethod.Post,
    `${CHAT}/read`,
    inChat((view, request) => {
      chats.markRead(view, requiredField(objectBody(request), 'last_read_message'));
      return jsonResponse({
        last_read_message: view.self.readMessageId,
        remaining_unread: chatActivity(view).unread,
        event_seq: events.sequence(view.self.userId),
      });
    }),
  );
  for (const [path, field, setting] of [
    ['pin', 'is_pinned', 'isPinned'],
    ['mute', 'is_muted', 'isMuted'],
    ['unread', 'unread', 'markedUnread'],
  ] as const) {
    route(
      HttpMethod.Patch,
      `${CHAT}/${path}`,
      inChat((view, request) => {
        chats.setSetting(view, setting, flag(objectBody(request), field));
        return emptyResponse();
      }),
    );
  }
  route(
    HttpMethod.Post,
    `${CHAT}/accept`,
    inChat((view) => {
      chats.setSetting(view, 'isRequest', false);
      return emptyResponse();
    }),
  );

  route(
    HttpMethod.Get,
    `${MESSENGER}/reactions/available`,
    requireAuth(() => jsonResponse(REACTION_CATALOG)),
  );
  route(
    HttpMethod.Get,
    REACTIONS,
    inChat((view, { params }) =>
      jsonResponse(
        messageReactions(requireMessage(view, params.messageId ?? ''), view.self.userId),
      ),
    ),
  );
  route(
    HttpMethod.Put,
    REACTIONS,
    inChat((view, request) => {
      const message = chats.setReactions(
        view,
        request.params.messageId ?? '',
        reactionInput(objectBody(request)),
      );
      return jsonResponse(messageReactions(message, view.self.userId));
    }),
  );
}
