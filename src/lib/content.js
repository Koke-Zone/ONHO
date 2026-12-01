/** Loads CMS pages and hydrates dynamic blocks with live data. */
const { knex, parseJson, getSetting } = require('../db');

const TYPE_LABEL = { event: 'Event Spaces', meeting: 'Meeting Rooms', alcove: 'Private Alcoves', workstation: 'Workstations' };
const PASS_LABEL = { workstation: 'Workstations', alcove: 'Alcoves', meeting: 'Meeting Rooms' };

function hoursText(hours) {
  const names = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
  const fmt = (t) => {
    const [h, m] = t.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  };
  const groups = [];
  for (const k of Object.keys(names)) {
    const v = hours[k];
    const label = v ? `${fmt(v[0])} – ${fmt(v[1])}` : 'Closed';
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.to = k;
    else groups.push({ from: k, to: k, label });
  }
  return groups.map((g) => `- **${names[g.from]}${g.from !== g.to ? '–' + names[g.to] : ''}:** ${g.label}`).join('\n');
}

async function productCards(where = {}, limit = 12) {
  const q = knex('products').where({ status: 'active' }).whereIn('type', ['retail', 'print']).orderBy('sort_order').limit(limit);
  if (where.categorySlugs) {
    const cats = await knex('categories').whereIn('slug', where.categorySlugs);
    q.whereIn('category_id', cats.map((c) => c.id));
  }
  return (await q).map(decorateProduct);
}

function decorateProduct(p) {
  return { ...p, images: parseJson(p.images, []), options: parseJson(p.options, []), faq: parseJson(p.faq, []) };
}

function decorateSpace(s) {
  return { ...s, images: parseJson(s.images, []), amenities: parseJson(s.amenities, []) };
}

async function hydrate(blocks) {
  const out = [];
  for (const b of blocks) {
    const data = typeof b.data === 'string' ? parseJson(b.data, {}) : b.data || {};
    const block = { id: b.id, type: b.type, data };
    try {
      switch (b.type) {
        case 'reviews': {
          block.reviews = await knex('reviews').where({ is_visible: true }).orderBy('sort_order').limit(Number(data.limit) || 10);
          const total = await knex('reviews').where({ is_visible: true }).count({ n: 'id' }).avg({ a: 'rating' }).first();
          block.summary = { count: Number(total.n), avg: Number(total.a || 5).toFixed(1) };
          break;
        }
        case 'product_strip': {
          const tabs = String(data.tabs || '').split(',').map((x) => x.trim()).filter(Boolean);
          if (tabs.length) {
            const cats = await knex('categories').whereIn('slug', tabs);
            block.tabs = [];
            for (const slug of tabs) {
              const c = cats.find((x) => x.slug === slug);
              if (!c) continue;
              block.tabs.push({ slug, name: c.name, products: await productCards({ categorySlugs: [slug] }, Number(data.limit) || 12) });
            }
          } else {
            block.products = await productCards(data.category ? { categorySlugs: [data.category] } : {}, Number(data.limit) || 12);
          }
          break;
        }
        case 'spaces_showcase': {
          const types = String(data.types || 'event,meeting,alcove,workstation').split(',').map((x) => x.trim());
          const spaces = (await knex('spaces').where({ is_active: true }).whereIn('type', types).orderBy('sort_order')).map(decorateSpace);
          block.groups = types.map((t) => ({ type: t, label: TYPE_LABEL[t], spaces: spaces.filter((s) => s.type === t) })).filter((g) => g.spaces.length);
          break;
        }
        case 'pass_cards': {
          const cats = String(data.categories || 'workstation,alcove').split(',').map((x) => x.trim());
          const plans = await knex('plans').where({ kind: 'pass', is_active: true }).whereIn('category', cats).orderBy('sort_order');
          block.groups = cats.map((c) => ({ category: c, label: PASS_LABEL[c], plans: plans.filter((p) => p.category === c) }));
          break;
        }
        case 'mailbox_plans': {
          const kinds = data.kind === 'personal' ? ['mailbox_personal'] : data.kind === 'business' ? ['mailbox_business'] : ['mailbox_personal', 'mailbox_business'];
          const plans = await knex('plans').where({ kind: 'mailbox', is_active: true }).whereIn('category', kinds).orderBy('sort_order');
          block.groups = kinds.map((k) => ({ category: k, label: k === 'mailbox_personal' ? 'Personal Mailbox' : 'Business Mailbox', plans: plans.filter((p) => p.category === k) }));
          break;
        }
        case 'resources':
          block.items = (await getSetting('resources')) || [];
          break;
        case 'projects_grid':
          block.projects = (await knex('projects').where({ is_published: true }).orderBy('sort_order').limit(Number(data.limit) || 8)).map((p) => ({ ...p, images: parseJson(p.images, []) }));
          break;
        case 'copy_configurator': {
          block.product = await knex('products').where({ type: 'copy' }).first();
          block.pricing = await getSetting('copy_pricing');
          break;
        }
        case 'form':
          if (data.form === 'space_inquiry') block.spaces = await knex('spaces').where({ is_active: true }).orderBy('sort_order');
          break;
        case 'info_columns': {
          const R = (await getSetting('booking')) || {};
          block.data = { ...data, items: (data.items || []).map((it) => ({ ...it, body: String(it.body || '').replace('{{hours}}', hoursText(R.hours || {})) })) };
          break;
        }
        default:
      }
    } catch (e) {
      console.error('[block]', b.type, e.message);
    }
    out.push(block);
  }
  return out;
}

async function loadPage(slug, { preview = false } = {}) {
  const page = await knex('pages').where({ slug }).first();
  if (!page || (page.status !== 'published' && !preview)) return null;
  const blocks = await knex('page_blocks').where({ page_id: page.id }).modify((q) => { if (!preview) q.where({ is_visible: true }); }).orderBy('sort_order');
  return { page, blocks: await hydrate(blocks) };
}

module.exports = { loadPage, hydrate, decorateProduct, decorateSpace, productCards, hoursText, TYPE_LABEL };
