export async function onRequestGet() {
  return new Response(
    JSON.stringify({
      ok: true,
      service: 'cron-atlas',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'access-control-allow-origin': '*',
      },
    }
  );
}
