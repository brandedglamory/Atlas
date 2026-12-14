import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest

MODULE_PATH = Path(__file__).parents[1] / "integrations" / "overlays" / "omnis-platform" / "omnis" / "atlas_openrouter_policy.py"
SPEC = importlib.util.spec_from_file_location("atlas_openrouter_policy", MODULE_PATH)
POLICY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(POLICY)


class OpenRouterOriginPolicyTests(unittest.TestCase):
    def test_overlay_patch_applies_to_the_pinned_upstream_config(self):
        repository = Path(__file__).parents[1]
        upstream = repository / "vendor" / "upstream" / "projects" / "omnis-platform" / "omnis"
        patch = repository / "integrations" / "overlays" / "omnis-platform" / "patches" / "0001-pin-openrouter-egress.patch"
        with tempfile.TemporaryDirectory() as directory:
            target_dir = Path(directory) / "omnis"
            target_dir.mkdir(parents=True)
            (target_dir / "config.py").write_text((upstream / "config.py").read_text(encoding="utf-8"), encoding="utf-8")
            (target_dir / "assistant.py").write_text((upstream / "assistant.py").read_text(encoding="utf-8"), encoding="utf-8")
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

    def test_accepts_only_canonical_https_origin_and_api_path(self):
        for value in (
            "https://openrouter.ai/api/v1",
            "https://openrouter.ai:443/api/v1",
            " HTTPS://OPENROUTER.AI/api/v1/ ",
        ):
            with self.subTest(value=value):
                self.assertEqual(
                    POLICY.validate_openrouter_base_url(value),
                    "https://openrouter.ai/api/v1",
                )

    def test_rejects_unapproved_hosts_and_schemes(self):
        for value in (
            "",
            "http://openrouter.ai/api/v1",
            "https://openrouter.ai.attacker.example/api/v1",
            "https://attacker.example/api/v1",
            "https://openrouter.ai:8443/api/v1",
            "https://user:secret@openrouter.ai/api/v1",
            "https://openrouter.ai/api/v2",
            "https://openrouter.ai/api/v1?next=https://attacker.example",
            "https://openrouter.ai/api/v1#fragment",
            "https://openrouter.ai:bad/api/v1",
        ):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    POLICY.validate_openrouter_base_url(value)


if __name__ == "__main__":
    unittest.main()
