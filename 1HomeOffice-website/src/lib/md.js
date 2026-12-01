
const sanitizeHtml = require('sanitize-html');

let marked;

async function getMarked() {
  if (!marked) {
    const module = await import('marked');
    marked = module.marked;
    marked.setOptions({ gfm: true, breaks: true });
  }
  return marked;
}

const allowed = {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat([
    'img', 'h1', 'h2', 'details', 'summary',
    'figure', 'figcaption', 'iframe'
  ]),
  allowedAttributes: {
    ...sanitizeHtml.defaults.allowedAttributes,
    img: ['src', 'alt', 'title', 'loading', 'width', 'height'],
    a: ['href', 'name', 'target', 'rel'],
    iframe: ['src', 'width', 'height', 'allow', 'allowfullscreen', 'loading', 'title'],
    '*': ['class'],
  },
  allowedIframeHostnames: [
    'www.google.com',
    'my.matterport.com',
    'tours.headbox.com',
    'www.youtube.com',
    'player.vimeo.com'
  ],
  transformTags: {
    a: (tagName, attribs) => {
      if (attribs.href && /^https?:\/\//.test(attribs.href) && !/1homeoffice\.com/.test(attribs.href)) {
        attribs.target = '_blank';
        attribs.rel = 'noopener';
      }
      return { tagName, attribs };
    },
    img: (tagName, attribs) => ({
      tagName,
      attribs: { loading: 'lazy', ...attribs }
    }),
  },
};

async function md(src) {
  if (!src) return '';
  const parser = await getMarked();
  return sanitizeHtml(parser.parse(String(src)), allowed);
}

/** Admin-authored raw HTML blocks: sanitized but permissive */
function safeHtml(src) {
  return sanitizeHtml(String(src || ''), {
    ...allowed,
    allowedTags: allowed.allowedTags.concat([
      'section', 'span', 'div', 'video', 'source',
      'table', 'thead', 'tbody', 'tr', 'td', 'th'
    ]),
    allowedAttributes: {
      ...allowed.allowedAttributes,
      '*': ['class', 'style', 'id'],
      video: ['src', 'autoplay', 'muted', 'loop', 'playsinline', 'poster', 'controls'],
      source: ['src', 'type']
    },
  });
}

module.exports = { md, safeHtml };
