# Servidor local do jogo: sem cache, abre o navegador só depois de estar no ar.
import os
import sys
import threading
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class Jogo(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def send_head(self):
        # ignora "já tenho em cache" e sempre entrega o arquivo atual
        del self.headers['If-Modified-Since']
        return super().send_head()

    def log_message(self, *args):
        pass


class Servidor(ThreadingHTTPServer):
    allow_reuse_address = False   # porta ocupada dá erro em vez de dividir


def main():
    pasta = os.path.dirname(os.path.abspath(__file__))
    for porta in range(8660, 8666):
        try:
            servidor = Servidor(('127.0.0.1', porta), partial(Jogo, directory=pasta))
            break
        except OSError:
            print(f'Porta {porta} ocupada, tentando a próxima...')
    else:
        sys.exit('Nenhuma porta livre entre 8660 e 8665. Feche outras janelas do jogo.')
    url = f'http://localhost:{porta}'
    print(f'Jogo no ar em {url}')
    print('Deixe esta janela aberta enquanto joga. Feche para encerrar.')
    if '--sem-navegador' not in sys.argv:
        threading.Timer(0.3, webbrowser.open, [url]).start()
    servidor.serve_forever()


if __name__ == '__main__':
    main()
