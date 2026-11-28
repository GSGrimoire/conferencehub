import importlib.util
import pathlib
import unittest
from types import SimpleNamespace
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('browser_fetch', pathlib.Path(__file__).resolve().parents[1] / 'scripts/browser-fetch.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
URL = 'https://conference.example/'


def req(url, method='GET', navigation=False):
    return SimpleNamespace(url=url, method=method, is_navigation_request=lambda: navigation)


class BrowserTests(unittest.TestCase):
    def test_route_boundary(self):
        self.assertTrue(module.permitted(req(URL, navigation=True), URL))
        self.assertTrue(module.permitted(req(URL + 'script.js'), URL))
        for request in (req('https://other.example/'), req('http://conference.example/'),
                        req(URL + 'submit', 'POST'), req(URL + 'next', navigation=True),
                        req('https://conference.example:444/')):
            self.assertFalse(module.permitted(request, URL))

    def test_private_resolution_rejected(self):
        with patch.object(module.socket, 'getaddrinfo', return_value=[(None, None, None, None, ('127.0.0.1', 443))]):
            with self.assertRaises(ValueError):
                module.public_host(URL)

    def test_rendered_javascript(self):
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            # Synthetic, intercepted fixture only; production CLI requires Chromium sandbox.
            browser = p.chromium.launch(headless=True, executable_path='/usr/bin/chromium' if pathlib.Path('/usr/bin/chromium').exists() else None)
            try:
                def fixture(route):
                    route.fulfill(status=200, content_type='text/html', body='<body><script>document.body.innerText="Conference 2027 " + "x".repeat(220)</script></body>')
                result = module.render(browser, URL, respond=fixture)
                self.assertIn('Conference 2027 ' + 'x' * 220, result['html'])
                self.assertEqual(result['url'], URL)
            finally:
                browser.close()


if __name__ == '__main__':
    unittest.main()
