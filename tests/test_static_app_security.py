import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).parents[1]
MODULE_PATH = ROOT / "integrations" / "overlays" / "omnis-platform" / "omnis" / "static_app_security.py"
SPEC = importlib.util.spec_from_file_location("static_app_security", MODULE_PATH)
SECURITY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SECURITY)


class StaticAppSecurityTests(unittest.TestCase):
    def test_static_gateway_patch_applies_to_pinned_omnis_api(self):
        upstream = ROOT / "vendor" / "upstream" / "projects" / "omnis-platform" / "omnis" / "api.py"
        patch = ROOT / "integrations" / "overlays" / "omnis-platform" / "patches" / "0002-secure-static-operator-gateway.patch"
        with tempfile.TemporaryDirectory() as directory:
            target_dir = Path(directory) / "omnis"
            target_dir.mkdir(parents=True)
            (target_dir / "api.py").write_text(upstream.read_text(encoding="utf-8"), encoding="utf-8")
            subprocess.run(["git", "init", "-q"], cwd=directory, check=True)
            result = subprocess.run(
                ["git", "apply", "--check", "-"],
                cwd=directory,
                input=patch.read_text(encoding="utf-8"),
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_titan_html_gets_hash_based_script_csp_and_no_external_connectivity(self):
        html = (ROOT / "apps" / "web" / "titan-omega" / "index.html").read_text(encoding="utf-8")
        secured, policy = SECURITY.secure_static_app_html(html)
        self.assertEqual(secured, html)
        self.assertIn("script-src 'self' 'sha256-", policy)
        self.assertNotIn("'unsafe-inline'", policy.split("script-src ", 1)[1].split(";", 1)[0])
        self.assertIn("connect-src 'self'", policy)
        self.assertIn("script-src-attr 'none'", policy)
        self.assertNotIn("fonts.googleapis.com", html)
        self.assertNotIn("fonts.gstatic.com", html)

    def test_omnis_command_receives_same_origin_credential_allowlist(self):
        html = (ROOT / "apps" / "web" / "omnis-command" / "index.html").read_text(encoding="utf-8")
        secured, policy = SECURITY.secure_static_app_html(html, allow_same_origin=True)
        self.assertIn('name="atlas-omnis-allowed-origins" content="self"', secured)
        self.assertIn("connect-src 'self'", policy)
        self.assertIn("script-src 'self' 'sha256-", policy)

    def test_rejects_external_scripts_and_inline_event_handlers(self):
        with self.assertRaisesRegex(ValueError, "external scripts"):
            SECURITY.secure_static_app_html('<script src="https://attacker.example/a.js"></script>')
        with self.assertRaisesRegex(ValueError, "inline event handlers"):
            SECURITY.secure_static_app_html('<button onclick="steal()">x</button><script>void 0;</script>')

    def test_rejects_missing_command_origin_meta(self):
        with self.assertRaisesRegex(ValueError, "meta tag is missing"):
            SECURITY.secure_static_app_html("<script>void 0;</script>", allow_same_origin=True)


if __name__ == "__main__":
    unittest.main()
