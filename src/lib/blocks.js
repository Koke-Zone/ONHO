/**
 * CMS block library. Each page is an ordered list of blocks; the admin editor
 * builds its forms from these schemas, and views/blocks/<type>.njk renders them.
 */
const cta = (n) => [
  { key: `cta${n}_label`, label: `Button ${n} label`, type: 'text' },
  { key: `cta${n}_url`, label: `Button ${n} link`, type: 'url' },
];
const heading = [
  { key: 'eyebrow', label: 'Eyebrow (small label above title)', type: 'text' },
  { key: 'title', label: 'Title', type: 'text' },
  { key: 'intro', label: 'Intro text', type: 'textarea' },
];

const BLOCKS = {
  hero_slider: {
    label: 'Hero slider', group: 'Heroes',
    fields: [
      { key: 'autoplay_seconds', label: 'Seconds per slide', type: 'number' },
      { key: 'slides', label: 'Slides', type: 'list', itemLabel: 'title', fields: [
        { key: 'eyebrow', label: 'Eyebrow', type: 'text' },
        { key: 'title', label: 'Title line 1', type: 'text' },
        { key: 'title_accent', label: 'Title line 2 (accent)', type: 'text' },
        { key: 'text', label: 'Text', type: 'textarea' },
        { key: 'media', label: 'Image or MP4 video', type: 'image' },
        ...cta(1), ...cta(2),
      ] },
    ],
  },
  hero: {
    label: 'Hero banner', group: 'Heroes',
    fields: [
      { key: 'style', label: 'Layout', type: 'select', options: ['full', 'split', 'compact'] },
      { key: 'eyebrow', label: 'Eyebrow', type: 'text' },
      { key: 'title', label: 'Title line 1', type: 'text' },
      { key: 'title_accent', label: 'Title line 2 (accent)', type: 'text' },
      { key: 'text', label: 'Text', type: 'textarea' },
      { key: 'media', label: 'Image or MP4 video', type: 'image' },
      ...cta(1), ...cta(2),
    ],
  },
  intro_split: {
    label: 'Text + images', group: 'Content',
    fields: [
      ...heading.slice(0, 2),
      { key: 'body', label: 'Body (Markdown)', type: 'md' },
      { key: 'bullets', label: 'Check-list items', type: 'list', itemLabel: 'text', fields: [{ key: 'text', label: 'Text', type: 'text' }] },
      { key: 'images', label: 'Images', type: 'list', itemLabel: 'alt', fields: [{ key: 'src', label: 'Image', type: 'image' }, { key: 'alt', label: 'Alt text', type: 'text' }] },
      { key: 'reverse', label: 'Images on the left', type: 'bool' },
      { key: 'tone', label: 'Background', type: 'select', options: ['white', 'cream', 'dark'] },
      ...cta(1), ...cta(2),
    ],
  },
  feature_grid: {
    label: 'Feature / card grid', group: 'Content',
    fields: [
      ...heading,
      { key: 'style', label: 'Card style', type: 'select', options: ['icon', 'image', 'numbered', 'plain'] },
      { key: 'columns', label: 'Columns', type: 'select', options: ['2', '3', '4'] },
      { key: 'tone', label: 'Background', type: 'select', options: ['white', 'cream', 'dark'] },
      { key: 'items', label: 'Cards', type: 'list', itemLabel: 'title', fields: [
        { key: 'image', label: 'Icon / image', type: 'image' },
        { key: 'title', label: 'Title', type: 'text' },
        { key: 'text', label: 'Text', type: 'textarea' },
        { key: 'link_label', label: 'Link label', type: 'text' },
        { key: 'link_url', label: 'Link', type: 'url' },
      ] },
      ...cta(1),
    ],
  },
  trust_strip: {
    label: 'Trust badges strip', group: 'Content',
    fields: [
      { key: 'items', label: 'Badges', type: 'list', itemLabel: 'label', fields: [{ key: 'icon', label: 'Icon', type: 'image' }, { key: 'label', label: 'Label', type: 'text' }] },
    ],
  },
  steps: {
    label: 'How it works (steps)', group: 'Content',
    fields: [
      ...heading,
      { key: 'image', label: 'Side image (optional)', type: 'image' },
      { key: 'items', label: 'Steps', type: 'list', itemLabel: 'title', fields: [
        { key: 'title', label: 'Title', type: 'text' }, { key: 'text', label: 'Text', type: 'textarea' }, { key: 'image', label: 'Image / icon', type: 'image' },
      ] },
      ...cta(1), ...cta(2),
    ],
  },
  tabs: {
    label: 'Tabs', group: 'Content',
    fields: [
      ...heading,
      { key: 'items', label: 'Tabs', type: 'list', itemLabel: 'label', fields: [
        { key: 'label', label: 'Tab label', type: 'text' }, { key: 'title', label: 'Title', type: 'text' }, { key: 'body', label: 'Body (Markdown)', type: 'md' },
        { key: 'image', label: 'Image', type: 'image' }, { key: 'link_label', label: 'Link label', type: 'text' }, { key: 'link_url', label: 'Link', type: 'url' },
      ] },
    ],
  },
  faq: {
    label: 'FAQ', group: 'Content',
    fields: [
      { key: 'title', label: 'Title', type: 'text' }, { key: 'intro', label: 'Intro', type: 'textarea' },
      { key: 'items', label: 'Questions', type: 'list', itemLabel: 'q', fields: [{ key: 'q', label: 'Question', type: 'text' }, { key: 'a', label: 'Answer (Markdown)', type: 'md' }] },
    ],
  },
  reviews: {
    label: 'Customer reviews', group: 'Dynamic',
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'intro', label: 'Intro', type: 'textarea' }, { key: 'limit', label: 'Max reviews', type: 'number' }],
  },
  cta_banner: {
    label: 'Call-to-action banner', group: 'Content',
    fields: [...heading.slice(0, 2), { key: 'text', label: 'Text', type: 'textarea' }, { key: 'image', label: 'Background image', type: 'image' }, ...cta(1), ...cta(2)],
  },
  logos: {
    label: 'Logo strip', group: 'Content',
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'text', label: 'Text', type: 'textarea' }, { key: 'items', label: 'Logos', type: 'list', itemLabel: 'alt', fields: [{ key: 'image', label: 'Logo', type: 'image' }, { key: 'alt', label: 'Name', type: 'text' }] }],
  },
  gallery: {
    label: 'Image gallery', group: 'Content',
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'intro', label: 'Intro', type: 'textarea' }, { key: 'images', label: 'Images', type: 'list', itemLabel: 'caption', fields: [{ key: 'src', label: 'Image', type: 'image' }, { key: 'caption', label: 'Caption', type: 'text' }] }],
  },
  video: {
    label: 'Video', group: 'Content',
    fields: [...heading.slice(0, 2), { key: 'text', label: 'Text', type: 'textarea' }, { key: 'src', label: 'MP4 video', type: 'image' }, { key: 'poster', label: 'Poster image', type: 'image' }],
  },
  product_strip: {
    label: 'Product carousel', group: 'Dynamic',
    fields: [...heading, { key: 'category', label: 'Category slug (blank = featured)', type: 'text' }, { key: 'tabs', label: 'Category tabs (comma-separated slugs)', type: 'text' }, { key: 'limit', label: 'Max products', type: 'number' }, ...cta(1)],
  },
  category_grid: {
    label: 'Category tiles', group: 'Content',
    fields: [...heading, { key: 'items', label: 'Tiles', type: 'list', itemLabel: 'title', fields: [{ key: 'image', label: 'Image', type: 'image' }, { key: 'title', label: 'Title', type: 'text' }, { key: 'url', label: 'Link', type: 'url' }] }],
  },
  spaces_showcase: {
    label: 'Spaces showcase', group: 'Dynamic',
    fields: [...heading, { key: 'types', label: 'Space types (comma-separated: event, meeting, alcove, workstation)', type: 'text' }, ...cta(1)],
  },
  pass_cards: {
    label: 'Pass pricing cards', group: 'Dynamic',
    fields: [...heading, { key: 'categories', label: 'Pass categories (comma-separated: workstation, alcove, meeting)', type: 'text' }, { key: 'note', label: 'Footnote', type: 'textarea' }],
  },
  mailbox_plans: {
    label: 'Mailbox plans', group: 'Dynamic',
    fields: [...heading, { key: 'kind', label: 'Which plans', type: 'select', options: ['both', 'personal', 'business'] }, { key: 'note', label: 'Footnote', type: 'textarea' }],
  },
  comparison_table: {
    label: 'Comparison table', group: 'Content',
    fields: [...heading.slice(0, 2), { key: 'columns', label: 'Column headings (comma-separated)', type: 'text' },
      { key: 'rows', label: 'Rows', type: 'list', itemLabel: 'label', fields: [{ key: 'label', label: 'Row label', type: 'text' }, { key: 'cells', label: 'Cells (comma-separated; use yes / no for ticks)', type: 'text' }] }],
  },
  resources: {
    label: 'Amenities / resources', group: 'Dynamic',
    fields: [...heading, { key: 'footnote', label: 'Footnote', type: 'textarea' }],
  },
  info_columns: {
    label: 'Info columns (hours, policy…)', group: 'Content',
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'items', label: 'Columns', type: 'list', itemLabel: 'title', fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'body', label: 'Body (Markdown)', type: 'md' }] }],
  },
  projects_grid: {
    label: 'Projects / portfolio', group: 'Dynamic',
    fields: [...heading, { key: 'limit', label: 'Max projects', type: 'number' }, ...cta(1)],
  },
  contact_block: {
    label: 'Contact + map', group: 'Dynamic',
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'text', label: 'Text', type: 'textarea' }, { key: 'show_map', label: 'Show map', type: 'bool' }, ...cta(1), ...cta(2)],
  },
  form: {
    label: 'Form', group: 'Dynamic',
    fields: [...heading.slice(0, 2), { key: 'intro', label: 'Intro', type: 'textarea' }, { key: 'form', label: 'Form', type: 'select', options: ['space_inquiry', 'design', 'shipping_quote', 'packing_quote', 'contact'] }],
  },
  copy_configurator: {
    label: 'Copy order configurator', group: 'Dynamic',
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'text', label: 'Text', type: 'textarea' }, { key: 'images', label: 'Gallery', type: 'list', itemLabel: 'src', fields: [{ key: 'src', label: 'Image', type: 'image' }] }],
  },
  tour: {
    label: 'Virtual tour embed', group: 'Content',
    fields: [...heading.slice(0, 2), { key: 'text', label: 'Text', type: 'textarea' }, { key: 'url', label: 'Matterport / tour URL', type: 'url' }],
  },
  rich_text: {
    label: 'Rich text', group: 'Content',
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'body', label: 'Body (Markdown)', type: 'md' }, { key: 'narrow', label: 'Narrow reading column', type: 'bool' }],
  },
  html: {
    label: 'Custom HTML', group: 'Advanced',
    fields: [{ key: 'html', label: 'HTML (sanitised)', type: 'code' }],
  },
};

module.exports = { BLOCKS };
