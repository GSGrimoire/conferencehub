"""Opt-in public-page renderer. Run only in an isolated editor environment."""
import ipaddress
import json
import socket
import sys
from urllib.parse import urlsplit

MAX_HTML = 2_000_000


def origin(url):
    p = urlsplit(url)
    if p.scheme != 'https' or not p.hostname or p.username or p.password or p.port not in (None, 443):
        raise ValueError('Only public HTTPS pages on port 443 are supported')
    return p.hostname.lower()


def public_host(url):
    host = origin(url)
    ips = {x[4][0] for x in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}
    if not ips or not all(ipaddress.ip_address(ip).is_global for ip in ips):
        raise ValueError('Host does not resolve exclusively to public addresses')


def permitted(request, url):
    try:
        return (request.method in ('GET', 'HEAD') and origin(request.url) == origin(url)
                and (not request.is_navigation_request() or request.url == url))
    except ValueError:
        return False


def render(browser, url, respond=None):
    context = browser.new_context(service_workers='block', accept_downloads=False,
                                  user_agent='ConferenceHubBot/0.1 (+https://github.com/GSGrimoire/conferencehub)')
    try:
        page = context.new_page()
        def handle(route):
            if not permitted(route.request, url):
                route.abort()
                return
            try:
                if respond is not None:  # synthetic fixture, never supplied by CLI
                    respond(route)
                    return
                response = route.fetch(max_redirects=0, timeout=10000)
                try:
                    if 300 <= response.status < 400:
                        route.abort()
                    else:
                        route.fulfill(response=response)
                finally:
                    response.dispose()
            except Exception:
                route.abort()
        context.route('**/*', handle)
        context.route_web_socket('**/*', lambda ws: ws.close())
        response = page.goto(url, wait_until='domcontentloaded', timeout=15000)
        if response is None or not response.ok or page.url != url:
            raise RuntimeError('Browser navigation failed or redirected')
        page.wait_for_function('document.body && document.body.innerText.trim().length >= 200', timeout=8000)
        html = page.content()
        if len(html.encode('utf-8')) > MAX_HTML:
            raise ValueError('Rendered page exceeds size limit')
        return {'url': page.url, 'html': html}
    finally:
        context.close()


def main():
    from playwright.sync_api import sync_playwright
    url = sys.argv[1]
    public_host(url)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, chromium_sandbox=True)
        try:
            print(json.dumps(render(browser, url), ensure_ascii=False))
        finally:
            browser.close()


if __name__ == '__main__':
    main()
