const { json, rest, verifyAdmin, getCoupon } = require('./coupon-campaign-lib');

function isGlobalCouponAdmin(profile) {
  return ['super_admin','admin'].includes(String(profile?.role || ''));
}
function canManageCoupon(profile,coupon){
  if(isGlobalCouponAdmin(profile)) return true;
  const area=String(profile?.area||'').trim().toLowerCase();
  const region=String(coupon?.region||coupon?.area||'').trim().toLowerCase();
  return ['regional_editor','regional_admin'].includes(String(profile?.role||'')) && !!area && area!=='all' && area===region;
}
function cleanIds(value) {
  const input = Array.isArray(value) ? value : [value];
  return [...new Set(input.map(v => String(v || '').trim()).filter(Boolean))].slice(0, 300);
}

async function deleteOne(id) {
  const rows = await rest(`coupon_redemptions?id=eq.${encodeURIComponent(id)}&select=id`, {
    method: 'DELETE',
    headers: { Prefer: 'return=representation' }
  });
  return Array.isArray(rows) ? rows.map(r => String(r.id)) : [];
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return json(200, { ok: true });
  if (event.httpMethod !== 'POST') return json(405, { ok: false, error: 'POST only' });

  try {
    const {profile}=await verifyAdmin(event);
    const body = JSON.parse(event.body || '{}');
    const action = String(body.action || '').trim();

    if (!['delete', 'delete_many'].includes(action)) {
      return json(400, { ok: false, error: '지원하지 않는 작업입니다.' });
    }

    const ids = cleanIds(action === 'delete' ? body.id : body.ids);
    if (!ids.length) return json(400, { ok: false, error: '삭제할 사용 내역 ID가 없습니다.' });

    // Authorize every requested record before any mutation, including mixed batches.
    if (!isGlobalCouponAdmin(profile)) {
      for (const id of ids) {
        const rows = await rest(`coupon_redemptions?select=coupon_id&id=eq.${encodeURIComponent(id)}&limit=1`);
        const row = Array.isArray(rows) ? rows[0] : null;
        const coupon = row?.coupon_id ? await getCoupon(row.coupon_id) : null;
        if (!coupon || !canManageCoupon(profile,coupon)) return json(403,{ok:false,error:'담당 지역의 쿠폰 기록만 삭제할 수 있습니다.'});
      }
    }
    const deletedIds = [];
    for (const id of ids) {
      const removed = await deleteOne(id);
      deletedIds.push(...removed);
    }

    // service role DELETE가 실제로 반영됐는지 서버에서 다시 확인한다.
    const remaining = [];
    for (const id of ids) {
      const rows = await rest(`coupon_redemptions?select=id&id=eq.${encodeURIComponent(id)}&limit=1`);
      if (Array.isArray(rows) && rows.length) remaining.push(id);
    }

    if (remaining.length) {
      return json(409, {
        ok: false,
        error: `${remaining.length}건이 데이터베이스에 남아 있어 삭제 완료로 처리하지 않았습니다.`,
        requested: ids.length,
        deleted: deletedIds.length,
        remaining_ids: remaining
      });
    }

    return json(200, {
      ok: true,
      requested: ids.length,
      deleted: ids.length,
      deleted_ids: ids
    });
  } catch (error) {
    console.error('[coupon-redemptions-admin]', error);
    return json(500, { ok: false, error: error?.message || String(error) });
  }
};
