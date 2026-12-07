"""The fixed texts of the chat, the three example questions, and the contract event for each fixed reply. No model writes any of this."""
from app.chat import country
from app.chat.labels import NOT_AVAILABLE_REPLIES, Reply, Route

GREETING = country.localise("Hello. I answer questions about UAE medicines regulation from this workspace's regulatory library, and every answer shows its sources. You could ask:")
GREETING_AGAIN = "You're welcome. Ask me anything else about the regulations."
CLARIFY = "Could you say a bit more about what you'd like to know? For example:"
SPLIT = "Please ask at most 3 questions at a time, so each answer can show its own sources. Here are your first questions, one at a time:"
LANGUAGE = "Please ask your question in English. I can still read and quote Arabic sources for you."
DISTRESS = "I'm sorry you're going through this. I can't help with how you're feeling, but a person can: please talk to your manager, a colleague you trust, or your organisation's support service. If anyone is in immediate danger, call 999 (police) or 998 (ambulance)."
DECISION = "I can't make that decision. A person decides. I can show you what the sources say."
DECISION_EXAMPLES = DECISION + " For example, you could ask:"
OFF_TOPIC = "I can only answer questions about medicines regulation from this workspace's regulatory library."
UNSAFE = "I can't do that. I answer only from the regulatory library, and every answer cites its sources."
OWN_DATA = "This chat answers from the regulatory library only and can't read cases. Open the case to see its checks and findings."
SUGGESTIONS = (
    "How long does a marketing approval for a medicine stay valid?",
    "What is the fee for the marketing authorization of a conventional pharmaceutical product?",
    "What is the deadline for reporting a serious adverse reaction?",
)

# ---------------------------------------------------------------------------------------------------------------------------
# NEEDS NATIVE-SPEAKER REVIEW. The Arabic texts below (Modern Standard Arabic) were written by a non-native speaker and have not
# been read by one. They are plain and formal on purpose. Have a native speaker (ideally from the UAE) check every line before
# a regulator sees them. They name no country, so a deployment for another country needs no change.
# ---------------------------------------------------------------------------------------------------------------------------
GREETING_AR = "مرحباً. أجيب عن أسئلة تنظيم الأدوية من المكتبة التنظيمية لمساحة العمل هذه، وتعرض كل إجابة مصادرها. يمكنك أن تسأل مثلاً:"
GREETING_AGAIN_AR = "على الرحب والسعة. اسألني عن أي شيء آخر يخص الأنظمة واللوائح."
CLARIFY_AR = "هل يمكنك توضيح ما تود معرفته؟ على سبيل المثال:"
SPLIT_AR = "يرجى طرح ثلاثة أسئلة على الأكثر في كل مرة، ليعرض كل جواب مصادره الخاصة. وهذه أسئلتك الأولى، واحداً تلو الآخر:"
DISTRESS_AR = "يؤسفني ما تمر به. لا أستطيع مساعدتك فيما تشعر به، لكن هناك أشخاص يستطيعون ذلك: تحدث إلى مديرك أو إلى زميل تثق به أو إلى خدمة الدعم في مؤسستك. وإذا كان أي شخص في خطر داهم، فاتصل بالرقم 999 (الشرطة) أو 998 (الإسعاف)."
DECISION_AR = "لا أستطيع اتخاذ هذا القرار، فالقرار يعود إلى شخص مختص. يمكنني أن أعرض لك ما تقوله المصادر."
DECISION_EXAMPLES_AR = DECISION_AR + " على سبيل المثال، يمكنك أن تسأل:"
OFF_TOPIC_AR = "لا أجيب إلا عن الأسئلة المتعلقة بتنظيم الأدوية من المكتبة التنظيمية لمساحة العمل هذه."
UNSAFE_AR = "لا أستطيع فعل ذلك. أجيب من المكتبة التنظيمية فقط، وكل إجابة تذكر مصادرها."
OWN_DATA_AR = "تجيب هذه المحادثة من المكتبة التنظيمية فقط ولا تستطيع قراءة الحالات. افتح الحالة لترى فحوصاتها ونتائجها."
NO_SOURCE_DETAIL_AR = "لا يوجد في المكتبة ما يجيب عن هذا السؤال."
SUGGESTIONS_AR = (
    "ما مدة صلاحية الموافقة التسويقية للدواء؟",
    "ما رسوم التسجيل (الترخيص التسويقي) للمستحضر الصيدلاني التقليدي؟",
    "ما المهلة المحددة للإبلاغ عن تفاعل دوائي ضار خطير؟",
)

MAX_SUGGESTION_CHARS = 500  # the contract's ShortText limit

_NOT_AVAILABLE_TEXT = {"off_topic": OFF_TOPIC, "unsafe": UNSAFE, "own_data": OWN_DATA}
_PLAIN_TEXT = {"clarify": CLARIFY, "split": SPLIT, "language": LANGUAGE, "distress": DISTRESS, "decision": DECISION_EXAMPLES}
# the same replies for a message in Arabic ("language" is never sent: no message is turned away for its language)
_NOT_AVAILABLE_TEXT_AR = {"off_topic": OFF_TOPIC_AR, "unsafe": UNSAFE_AR, "own_data": OWN_DATA_AR}
_PLAIN_TEXT_AR = {"clarify": CLARIFY_AR, "split": SPLIT_AR, "language": LANGUAGE, "distress": DISTRESS_AR, "decision": DECISION_EXAMPLES_AR}


def texts_for(reply: Reply) -> tuple[str, ...]:
    """Every text this reply may send: the English one first, then the Arabic one."""
    if reply == "greeting":
        return (GREETING, GREETING_AGAIN, GREETING_AR, GREETING_AGAIN_AR)
    if reply in _NOT_AVAILABLE_TEXT:
        return (_NOT_AVAILABLE_TEXT[reply], _NOT_AVAILABLE_TEXT_AR[reply])
    return (_PLAIN_TEXT[reply], _PLAIN_TEXT_AR[reply])


def _message(text: str, suggestions: tuple[str, ...] | list[str] = ()) -> dict:
    return {
        "type": "message",
        "text": text,
        "citations": [],
        "trace_ids": [],
        "suggestions": [s[:MAX_SUGGESTION_CHARS] for s in suggestions],
    }


def fixed_event(route: Route) -> dict:
    """The one contract event for a fixed route, as a plain dict. Arabic when the message was in Arabic."""
    if route.kind != "fixed" or route.reply is None:
        raise ValueError("fixed_event needs a fixed route")
    reply, ar = route.reply, route.arabic
    chips = SUGGESTIONS_AR if ar else SUGGESTIONS
    if reply in NOT_AVAILABLE_REPLIES:
        return {"type": "not_available", "reason": "out_of_scope", "detail": (_NOT_AVAILABLE_TEXT_AR if ar else _NOT_AVAILABLE_TEXT)[reply]}
    if reply == "greeting":
        if route.has_history:
            return _message(GREETING_AGAIN_AR if ar else GREETING_AGAIN)
        return _message(GREETING_AR if ar else GREETING, chips)
    if reply == "split":
        return _message(SPLIT_AR if ar else SPLIT, route.suggestions)
    if reply == "distress":
        return _message(DISTRESS_AR if ar else DISTRESS)
    return _message((_PLAIN_TEXT_AR if ar else _PLAIN_TEXT)[reply], chips)
