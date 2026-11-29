"""Where a quote sits in the dossier. Anchors look like `d-1042-22:v1:p3`: document, version, page."""
import re
from collections.abc import Iterable

from pharmalign_contracts.server import models as m

from .stores import STORES

DOCUMENTS = STORES["dossier_document"]
_PAGE = re.compile(r"^p(\d+)$")


def anchors_of(check: m.CheckDetail) -> list[str]:
    """Every anchor the check quotes, in order, once each."""
    seen: list[str] = []
    for e in [*check.evidence, *(e for f in check.extracted for e in f.evidence), *(check.challenge.evidence if check.challenge else [])]:
        if e.anchor not in seen:
            seen.append(e.anchor)
    return seen


async def sources_for(ctx, anchors: Iterable[str]) -> list[m.EvidenceSource]:
    """The dossier file, page and language for each anchor that points into the dossier. Others are skipped."""
    out: list[m.EvidenceSource] = []
    docs: dict[str, m.DossierDocument | None] = {}
    for anchor in anchors:
        parts = anchor.split(":")
        if len(parts) != 3:
            continue
        doc_id, _version, position = parts
        if doc_id not in docs:
            docs[doc_id] = await DOCUMENTS.get(ctx, doc_id)
        doc = docs[doc_id]
        if doc is None:
            continue
        page = _PAGE.match(position)
        out.append(m.EvidenceSource(
            anchor=anchor, document_id=doc.id, filename=doc.filename, module=doc.module,
            page=int(page.group(1)) if page else None, language=doc.language,
        ))
    return out
