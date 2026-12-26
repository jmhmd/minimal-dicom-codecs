"""Passes TCP connections on to port 443 of a server, at a limited rate and 20 ms later each way. For edge.mjs.

usage: python3 -I tcprelay.py IP MBPS     writes the port that it listens on

A small receive buffer keeps the queue at the server, as on a real slow link. There the server can still decide what to send next."""
import queue
import socket
import sys
import threading
import time

IP, RATE, DELAY = sys.argv[1], float(sys.argv[2]) * 1e6 / 8, 0.020
lock, free = threading.Lock(), 0.0  # until when the link is taken, for all connections together


def deliver(waiting, to):
    while (item := waiting.get()) is not None:
        due, data = item
        time.sleep(max(0, due - time.monotonic()))
        try:
            to.sendall(data)
        except OSError:
            return
    try:
        to.shutdown(socket.SHUT_WR)
    except OSError:
        pass


def take(source, to, limited):
    global free
    waiting = queue.Queue()
    threading.Thread(target=deliver, args=(waiting, to), daemon=True).start()
    while True:
        try:
            data = source.recv(2800 if limited else 65536)
        except OSError:
            data = b""
        if not data:
            return waiting.put(None)
        now = time.monotonic()
        if limited:
            with lock:
                now = free = max(free, now) + len(data) / RATE
        waiting.put((now + DELAY, data))
        time.sleep(max(0, now - time.monotonic() - 0.03))


listener = socket.create_server(("127.0.0.1", 0), backlog=50)
print(listener.getsockname()[1], flush=True)
while True:
    client, _ = listener.accept()
    server = socket.socket()
    server.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 32768)
    for s in (client, server):
        s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    try:
        server.connect((IP, 443))
    except OSError:
        client.close()
        continue
    threading.Thread(target=take, args=(client, server, False), daemon=True).start()
    threading.Thread(target=take, args=(server, client, True), daemon=True).start()
