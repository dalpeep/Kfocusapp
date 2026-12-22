# Regional popup settings release (2026-12-22)
Production newsroom v117 / source version 69.0.1, based on deployed v116 (69.0.0), not the older repository function source. Keep this patch when synchronizing the newsroom source. The production database migration below is already applied. Do not re-run without checking the migration history.

Insert the following block immediately after `const auth = await authorize(req);` in the deployed newsroom handler. Preserve its existing custom authorization and public home settings.

```ts
    // Popup settings: authorize the actual profile, not the requested region.
    const profile = 'profile' in auth ? auth.profile : null;
    const scopeRaw = String(profile?.area || '').trim().toLowerCase();
    const scope = scopeRaw === 'denver' ? 'colorado' : scopeRaw;
    const popupAction = action === 'get_popup_settings' || action === 'save_popup_settings';
    if (popupAction || action === 'get_settings' || action === 'save_settings') {
      if (profile?.role === 'regional_editor' && (!scope || scope === 'all' || scope !== region))
        return json({ok:false,error:'담당 지역만 관리할 수 있습니다.'},403);
      if (profile?.role === 'regional_editor' && action === 'save_settings')
        return json({ok:false,error:'총괄 관리자 전용 설정입니다.'},403);
      if (popupAction) {
        if (!profile || !['super_admin','regional_editor'].includes(profile.role))
          return json({ok:false,error:'관리자 로그인이 필요합니다.'},403);
        const popupFields = (config:any) => Object.fromEntries(['promo_popups','promo_popup_settings','promo_video'].filter(k=>Object.hasOwn(config || {},k)).map(k=>[k,config[k]]));
        if (action === 'get_popup_settings') {
          const {data,error} = await admin.from('newsroom_settings').select('home_config').eq('region',region).maybeSingle();
          if (error) throw error;
          return json({ok:true,version:VERSION,settings:{region,home_config:popupFields(data?.home_config)}});
        }
        const config = body.popup_config;
        if (!config || typeof config !== 'object' || Array.isArray(config) ||
            Object.keys(config).length !== 3 || !Array.isArray(config.promo_popups) ||
            !config.promo_popup_settings || typeof config.promo_popup_settings !== 'object' || Array.isArray(config.promo_popup_settings) ||
            !config.promo_video || typeof config.promo_video !== 'object' || Array.isArray(config.promo_video))
          return json({ok:false,error:'팝업 설정 형식이 올바르지 않습니다.'},400);
        const {data,error} = await admin.rpc('dtm_save_popup_settings_v1',{p_region:region,p_config:config});
        if(error) throw error;
        return json({ok:true,version:VERSION,settings:{region,home_config:popupFields(data)}});
      }
    }
````

Database migration:

```sql
create or replace function public.dtm_save_popup_settings_v1(p_region text,p_config jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if p_region is null or p_region !~ '^[a-z][a-z0-9_-]{0,63}$' or p_region='all' then raise exception 'Invalid region'; end if;
 if jsonb_typeof(p_config) is distinct from 'object' then raise exception 'Invalid popup config'; end if;
 if (p_config - array['promo_popups','promo_popup_settings','promo_video']) <> '{}'::jsonb or jsonb_typeof(p_config->'promo_popups') is distinct from 'array' or jsonb_typeof(p_config->'promo_popup_settings') is distinct from 'object' or jsonb_typeof(p_config->'promo_video') is distinct from 'object' then raise exception 'Invalid popup config fields'; end if;
 insert into public.newsroom_settings(region) values(p_region) on conflict(region) do nothing;
 update public.newsroom_settings set home_config=home_config || p_config,updated_at=now() where region=p_region returning home_config into result;
 return result;
end $$;
revoke all on function public.dtm_save_popup_settings_v1(text,jsonb) from public, anon, authenticated;
grant execute on function public.dtm_save_popup_settings_v1(text,jsonb) to service_role;
drop policy "newsroom settings authenticated read" on public.newsroom_settings;
drop policy "newsroom settings authenticated write" on public.newsroom_settings;
create policy "newsroom settings scoped administrator read" on public.newsroom_settings for select to authenticated using (exists (select 1 from public.profiles p where p.user_id=(select auth.uid()) and (p.role='super_admin' or (p.role='regional_editor' and lower(trim(p.area)) not in ('','all') and (case lower(trim(p.area)) when 'denver' then 'colorado' else lower(trim(p.area)) end)=region))));
create policy "newsroom settings super administrator write" on public.newsroom_settings for all to authenticated using (exists (select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.role='super_admin')) with check (exists (select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.role='super_admin'));
```
