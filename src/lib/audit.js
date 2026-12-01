const { insert } = require('../db');

async function audit(req, action, entity, entityId, details) {
  try {
    await insert('audit_log', {
      admin_user_id: req && req.admin ? req.admin.id : null,
      action, entity, entity_id: entityId || null,
      details: details ? JSON.stringify(details).slice(0, 4000) : null,
    });
  } catch (e) {
    console.error('[audit]', e.message);
  }
}

module.exports = { audit };
