import { MarkdownPageEvent } from 'typedoc-plugin-markdown';

/** Страницы TypeDoc не хранятся в Git. Запрос истории для каждой из них даёт пустой результат. */
export function load(app) {
  app.renderer.on(MarkdownPageEvent.END, (page) => {
    page.contents = `---\nlastUpdated: false\n---\n\n${page.contents}`;
  });
}
