import asyncio, itertools, os, pathlib
from aiosmtpd.controller import Controller
out = pathlib.Path(os.environ.get("STACK_DIR", "/tmp/mes-stack")) / "mail"; counter = itertools.count(1)
class H:
    async def handle_DATA(self, server, session, envelope):
        n = next(counter)
        (out / f"{n:03d}.eml").write_bytes(envelope.original_content or envelope.content)
        (out / f"{n:03d}.to").write_text(",".join(envelope.rcpt_tos))
        return "250 OK"
c = Controller(H(), hostname="127.0.0.1", port=2500); c.start()
asyncio.get_event_loop().run_forever()
