"""The country this deployment serves, from settings, so a new country changes configuration and not the agent.

PHARMALIGN_KA_COUNTRY: the name the prompts and the greeting use (default "UAE").
PHARMALIGN_KA_REGION: a regional body whose guidance covers the country (default "GCC", the Gulf Health Council); empty for none.
The defaults give the UAE texts exactly as they were written.
"""
import os
from collections.abc import Mapping

COUNTRY_ENV = "PHARMALIGN_KA_COUNTRY"
REGION_ENV = "PHARMALIGN_KA_REGION"
DEFAULT_COUNTRY = "UAE"
DEFAULT_REGION = "GCC"


def country(env: Mapping[str, str] | None = None) -> str:
    env = os.environ if env is None else env
    return (env.get(COUNTRY_ENV) or DEFAULT_COUNTRY).strip()


def region(env: Mapping[str, str] | None = None) -> str:
    env = os.environ if env is None else env
    value = env.get(REGION_ENV)
    return DEFAULT_REGION if value is None else value.strip()


def is_default(env: Mapping[str, str] | None = None) -> bool:
    return country(env) == DEFAULT_COUNTRY and region(env) == DEFAULT_REGION


def localise(text: str, env: Mapping[str, str] | None = None) -> str:
    """A text written for the UAE, for this deployment's country."""
    return text if country(env) == DEFAULT_COUNTRY else text.replace("UAE", country(env))
