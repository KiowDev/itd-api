export const CONTEXT7_ENDPOINT =
  'https://context7.com/api/v2/ask?siteKey=ask_c1c00007169ab2b1c7d0b592';

export const CONTEXT7_SEARCH_TEXT =
  `This site has a search endpoint: ${CONTEXT7_ENDPOINT}&query=<URL-encoded question>. ` +
  'It returns documentation that answers the question, with a source link for each part. ' +
  'No API key is needed. If nothing matches, it says so.';