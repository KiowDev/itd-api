---
layout: home
title: itd-api — TypeScript SDK для итд.com
titleTemplate: false
description: "Документация TypeScript SDK для итд.com. Установка, авторизация, примеры кода и справочник API."
---

<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import SdkProjection from './theme/SdkProjection.vue';

const examples = ref(null);
const showHint = ref(true);
let observer;

onMounted(() => {
  observer = new IntersectionObserver(([entry]) => {
    showHint.value = !entry.isIntersecting && entry.boundingClientRect.top > 0;
  }, { rootMargin: '0px 0px -8px' });
  observer.observe(examples.value);
});

onUnmounted(() => observer?.disconnect());
</script>

<main class="handbook">
<header class="cover">
 <div class="intro">
  <div>
   <h1>itd-api</h1>
   <p class="subtitle">TypeScript SDK для&nbsp;итд.com</p>
   <div class="install">
    <a href="./quickstart/">Быстрый старт <span aria-hidden="true">→</span></a>

```sh
npm install itd-api
```

   </div>
   <div class="platforms">Node.js 18+ · Браузер · Bun · Deno · React&nbsp;Native</div>
  </div>
  <SdkProjection />
 </div>
 <a class="scroll-link vp-raw" :class="{ hidden: !showHint }" href="#examples">К примерам <span aria-hidden="true">↓</span></a>
</header>

 <div ref="examples" id="examples" class="getting-started">
  <section>
   <h2>Примеры</h2>

::: code-group

```ts [Профиль]
import { ItdClient } from 'itd-api';

const auth = process.env.ITD_TOKEN;
const itd = new ItdClient({ auth });
const me = await itd.users.me();

console.log(me.username, me.followersCount);
```

```ts [Лента]
import { FeedTab, ItdClient } from 'itd-api';

const auth = process.env.ITD_TOKEN;
const itd = new ItdClient({ auth });
const tab = FeedTab.Popular;
const { items } = await itd.posts.list({ tab });

for (const post of items) console.log(post.content);
```

```ts [Чаты]
import { ItdClient } from 'itd-api';

const auth = process.env.ITD_TOKEN;
const itd = new ItdClient({ auth });
const { chats } = await itd.chats.list({ limit: 10 });

for (const chat of chats) {
  console.log(chat.title, chat.unreadCount);
}
```

:::

  </section>
  <section class="topics">
   <h2>Руководства</h2>
   <a href="./authentication/">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M14 14a6 6 0 1 0-4-4l-7 7v4h4v-3h3v-1z"/><circle cx="16" cy="8" r="1"/></svg>
    Авторизация и сессии
   </a>
   <a href="./reference/posts">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5H4v16h16v-8M18 3l3 3-10 10-4 1 1-4z"/></svg>
    Публикация постов
   </a>
   <a href="./events/">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 12h5l3-9 4 18 3-9h5"/></svg>
    События и уведомления
   </a>
   <a href="./packages/chat-bot">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 4h18v13H9l-6 4zM8 9v3m8-3v3"/></svg>
    Бот для чатов
   </a>
   <a href="./api/">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/></svg>
    Типы и сигнатуры API
   </a>
  </section>
 </div>

 <section class="extensions">
  <div>
   <h2>Пакеты</h2>
   <p>Дополнения к itd-api устанавливаются отдельно через npm.</p>
  </div>
  <a href="./packages/captcha">
   <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 11l3 3 5-6"/></svg>
   <code>@itd-api/captcha</code>
   <span>Получайте токен капчи для входа через локальный браузер.</span>
  </a>
  <a href="./packages/proxy">
   <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 5h5v5H3zM16 14h5v5h-5zM8 7.5h8l-2-2m2 2-2 2M16 16.5H8l2-2m-2 2 2 2"/></svg>
   <code>@itd-api/proxy</code>
   <span>Направляйте HTTP и WebSocket через HTTP, HTTPS или SOCKS5-прокси.</span>
  </a>
  <a href="./packages/cache">
   <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0"/></svg>
   <code>@itd-api/cache</code>
   <span>Кэшируйте ответы и объединяйте одинаковые запросы.</span>
  </a>
  <a href="./packages/hydrate">
   <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/></svg>
   <code>@itd-api/hydrate</code>
   <span>Вызывайте методы прямо на объектах постов, профилей и комментариев.</span>
  </a>
  <a href="./packages/chat-bot">
   <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 4h18v13H9l-6 4zM8 9v3m8-3v3"/></svg>
   <code>@itd-api/chat-bot</code>
   <span>Обрабатывайте команды и ведите диалоги с пользователями в чатах.</span>
  </a>
  <a href="./packages/crypto">
   <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>
   <code>@itd-api/crypto</code>
   <span>Скрывайте отдельные фрагменты текста в постах и комментариях.</span>
  </a>
  <a href="./packages/testing">
   <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 3h8m-6 0v7L4 20q0 1 1 1h14q1 0 1-1l-6-10V3M8 14h8"/></svg>
   <code>@itd-api/testing</code>
   <span>Тестируйте код без сети на заранее заданных ответах API и событиях.</span>
  </a>
 </section>
</main>
