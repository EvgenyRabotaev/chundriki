// Публикация опубликованной новости сайта в Discord-канал (bot_config.discord_news_channel_id).
// Вызывается тем же триггером, что и telegram-news, с телом {"id": N}.
import { sb, getConfig, discord, discordUpload } from '../_shared/common.ts';
import { teaser, postImage, postVideo } from '../_shared/news_text.ts';

const SECRET = Deno.env.get('SYNC_SECRET')!;
const SITE = 'https://chundriki.top/';
// лимит вложения для ботов без буста — 20 MiB (с 03.09.2026); берём с запасом
const MAX_UPLOAD = 19 * 1024 * 1024;

Deno.serve(async (req) => {
  if (!SECRET || req.headers.get('x-sync-secret') !== SECRET) return new Response('forbidden', { status: 403 });
  try {
    const { id } = await req.json();
    const channel = await getConfig('discord_news_channel_id');
    if (!channel) return Response.json({ status: 'no channel' });
    const { data: n } = await sb.from('news').select('id, title, body, image_url, status').eq('id', id).single();
    if (!n) return Response.json({ status: 'no news' });
    if (n.status !== 'published') return Response.json({ status: 'draft, skipped' });
    const link = `${SITE}news.html?id=${n.id}`;
    const embed: Record<string, unknown> = {
      title: `🪖 ${n.title}`.slice(0, 256),
      url: link,
      description: `${teaser(n.body ?? '')}\n\n👉 [Читать на сайте Чундриков](${link})`,
      color: 0x8a9a5b,
    };
    const img = postImage(n.image_url, n.body ?? '', SITE);
    if (img) embed.image = { url: img };
    const payload = { embeds: [embed], allowed_mentions: { parse: [] } };
    // видео в новости: прикрепляем mp4 файлом (Discord играет его прямо в чате);
    // если файл не скачался или слишком большой — даём прямую ссылку, Discord встроит плеер по ней
    const video = postVideo(n.body ?? '', SITE);
    let r: any = null, videoMode = 'none';
    if (video) {
      try {
        const vr = await fetch(video);
        const len = +(vr.headers.get('content-length') || 0);
        if (vr.ok && len > 0 && len <= MAX_UPLOAD) {
          const name = video.split('/').pop() || 'video.mp4';
          r = await discordUpload(`/channels/${channel}/messages`, payload, [{ name, data: await vr.blob() }]);
          videoMode = 'file';
        } else { await vr.body?.cancel(); }
      } catch (e) { console.error('video upload failed', (e as Error).message); }
      if (!r) { r = await discord(`/channels/${channel}/messages`, 'POST', { ...payload, content: `🎬 ${video}` }); videoMode = 'link'; }
    } else {
      r = await discord(`/channels/${channel}/messages`, 'POST', payload);
    }
    return Response.json({ status: r?.id ? 'sent' : 'error', video: videoMode, error: r?.id ? undefined : JSON.stringify(r).slice(0, 300) });
  } catch (e) {
    return Response.json({ status: 'error', message: String((e as Error).message).slice(0, 300) }, { status: 500 });
  }
});
