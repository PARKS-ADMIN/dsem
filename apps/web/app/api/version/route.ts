/** 지금 서버에 올라가 있는 배포 번호 (새 버전 배너가 1분마다 확인, D-076) */
export async function GET() {
  return Response.json({ version: process.env.APP_VERSION ?? "" }, { headers: { "cache-control": "no-store" } });
}
