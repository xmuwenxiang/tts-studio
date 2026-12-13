"""Built-in voice design presets, OpenAI alias mappings, and OmniVoice structured attribute definitions."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

BUILTIN_VOICES: List[Dict[str, Any]] = [
    {
        "id": "preset-gentle-female",
        "name": "温柔知性女声",
        "type": "preset",
        "category": "中文",
        "description": "年轻女性，声音温柔清澈，语速适中，吐字清晰自然，富有亲和力",
        "omnivoice_instruct": "女，青年，中音调",
        "tags": ["中文", "女声", "温柔", "日常"],
        "sample_text": "你好，欢迎使用本地语音合成工作台，我可以为你呈现自然流畅的中文语音。",
    },
    {
        "id": "preset-warm-male",
        "name": "沉稳磁性男声",
        "type": "preset",
        "category": "中文",
        "description": "青年至中年男性，嗓音低沉温暖，富有磁性，语调沉稳从容",
        "omnivoice_instruct": "男，中年，低音调",
        "tags": ["中文", "男声", "沉稳", "旁白"],
        "sample_text": "夜色渐深，城市的灯光在窗外静静闪烁，故事正从这一刻缓缓展开。",
    },
    {
        "id": "preset-news-anchor",
        "name": "新闻播音主持",
        "type": "preset",
        "category": "中文",
        "description": "专业新闻主播女声，发音标准字正腔圆，节奏明快，端庄大气",
        "omnivoice_instruct": "女，中年，中音调",
        "tags": ["中文", "播音", "专业", "资讯"],
        "sample_text": "各位观众大家好，欢迎收看今天的科技早报。本地端侧大模型推理能力正在迈入全新阶段。",
    },
    {
        "id": "preset-energetic-youth",
        "name": "元气活力少女",
        "type": "preset",
        "category": "中文",
        "description": "活泼开朗的年轻女生，声音甜美清脆，语速偏快，充满热情和朝气",
        "omnivoice_instruct": "女，少年，高音调",
        "tags": ["中文", "女声", "活泼", "短视频"],
        "sample_text": "哇，这也太酷了吧！居然直接在本地电脑上就能实时合成这么逼真的声音！",
    },
    {
        "id": "preset-empress",
        "name": "深宫威严女声",
        "type": "preset",
        "category": "戏剧",
        "description": "中老年女性，声音低沉有力，语速缓慢而深思熟虑，自带威严与压迫感",
        "omnivoice_instruct": "女，老年，低音调",
        "tags": ["中文", "戏剧", "配音", "威严"],
        "sample_text": "哀家在这深宫待了四十年，什么风浪没见过？你以为这点小事能瞒得过哀家？",
    },
    {
        "id": "preset-whisper-female",
        "name": "轻声耳语女声",
        "type": "preset",
        "category": "风格",
        "description": "年轻女性，轻声耳语，充满亲密感与安抚氛围",
        "omnivoice_instruct": "女，青年，耳语",
        "tags": ["中文", "女声", "耳语", "ASMR"],
        "sample_text": "嘘，别出声，静静听风吹过树梢的声音，一切都会慢慢好起来的。",
    },
    {
        "id": "preset-cantonese-male",
        "name": "地道粤语男声",
        "type": "preset",
        "category": "方言",
        "description": "粤语，中年男性，语气自然随和，地道港式口音",
        "omnivoice_instruct": "男，中年，中音调",
        "omnivoice_language": "yue",
        "tags": ["粤语", "方言", "男声"],
        "sample_text": "伙計，唔該一個A餐，凍奶茶少甜，多謝晒！",
    },
    {
        "id": "preset-sichuan-female",
        "name": "爽朗四川女声",
        "type": "preset",
        "category": "方言",
        "description": "四川话，年轻女性，热情爽朗，语气活泼接地气",
        "omnivoice_instruct": "女，青年，高音调，四川话",
        "tags": ["四川话", "方言", "女声"],
        "sample_text": "走嘛，今天晚上切吃火锅，毛肚鸭肠点起，巴适得板！",
    },
    {
        "id": "preset-dongbei-male",
        "name": "豪爽东北男声",
        "type": "preset",
        "category": "方言",
        "description": "东北话，中年男性，热情豪爽，接地气有喜感",
        "omnivoice_instruct": "男，中年，中音调，东北话",
        "tags": ["东北话", "方言", "男声"],
        "sample_text": "哎呀妈呀，老铁你可算来了！赶紧进屋暖和暖和，整点烧烤唠唠嗑！",
    },
    {
        "id": "preset-english-narrator",
        "name": "English Narrator",
        "type": "preset",
        "category": "English",
        "description": "Warm, articulate English male narrator with calm pacing and studio clarity",
        "omnivoice_instruct": "male, middle-aged, low pitch, british accent",
        "omnivoice_language": "en",
        "tags": ["English", "Narrator", "Male", "British"],
        "sample_text": "Welcome to the local speech synthesis studio. High-fidelity speech is now running entirely on your machine.",
    },
    {
        "id": "preset-english-soft-female",
        "name": "English Soft Female",
        "type": "preset",
        "category": "English",
        "description": "Young woman with a warm, gentle, conversational English voice, natural rhythm",
        "omnivoice_instruct": "female, young adult, moderate pitch, american accent",
        "omnivoice_language": "en",
        "tags": ["English", "Female", "American"],
        "sample_text": "Hey there! Take a deep breath, relax, and let me walk you through everything step by step.",
    },
    {
        "id": "preset-japanese-female",
        "name": "日语温柔女声",
        "type": "preset",
        "category": "日本語",
        "description": "優しい声の若い日本人女性、丁寧で落ち着いた話し方",
        "omnivoice_instruct": "female, young adult, moderate pitch",
        "omnivoice_language": "ja",
        "tags": ["日本語", "女声", "温柔"],
        "sample_text": "こんにちは、ローカル環境で動作する音声合成スタジオへようこそ。",
    },
]

# OpenAI `/v1/audio/speech` standard voice name mappings -> VoxCPM2 natural language descriptions
OPENAI_VOICE_ALIASES: Dict[str, str] = {
    "alloy": "Neutral, balanced, clear voice with natural studio pacing",
    "echo": "Calm, resonant young male voice with steady and clear delivery",
    "fable": "Expressive storyteller voice with warm British-leaning cadence and engaging tone",
    "onyx": "Deep, authoritative mature male voice, rich bass, measured pace",
    "nova": "Warm, bright, friendly young female voice with clear articulation",
    "shimmer": "Soft, gentle, soothing female voice with light and airy timbre",
    "ash": "Crisp, direct, composed male voice with modern conversational tone",
    "coral": "Cheerful, energetic female voice with lively and expressive intonation",
    "sage": "Wise, calm, measured voice suitable for narration and explanations",
}

# OpenAI `/v1/audio/speech` standard voice name mappings -> strictly valid OmniVoice attribute instructs
OPENAI_OMNIVOICE_ALIASES: Dict[str, str] = {
    "alloy": "female, young adult, moderate pitch",
    "echo": "male, young adult, moderate pitch",
    "fable": "male, middle-aged, moderate pitch, british accent",
    "onyx": "male, middle-aged, very low pitch",
    "nova": "female, young adult, high pitch",
    "shimmer": "female, young adult, moderate pitch, whisper",
    "ash": "male, young adult, low pitch, american accent",
    "coral": "female, teenager, high pitch",
    "sage": "male, elderly, low pitch",
}

# OmniVoice structured voice design attribute categories (matching omnivoice.utils.voice_design)
OMNIVOICE_ATTRIBUTE_CATEGORIES: List[Dict[str, Any]] = [
    {
        "key": "gender",
        "label": "性别",
        "en_label": "Gender",
        "options": [
            {"value": "male", "zh": "男", "label": "男 (male)"},
            {"value": "female", "zh": "女", "label": "女 (female)"},
        ],
    },
    {
        "key": "age",
        "label": "年龄",
        "en_label": "Age",
        "options": [
            {"value": "child", "zh": "儿童", "label": "儿童 (child)"},
            {"value": "teenager", "zh": "少年", "label": "少年 (teenager)"},
            {"value": "young adult", "zh": "青年", "label": "青年 (young adult)"},
            {"value": "middle-aged", "zh": "中年", "label": "中年 (middle-aged)"},
            {"value": "elderly", "zh": "老年", "label": "老年 (elderly)"},
        ],
    },
    {
        "key": "pitch",
        "label": "音调",
        "en_label": "Pitch",
        "options": [
            {"value": "very low pitch", "zh": "极低音调", "label": "极低音调 (very low)"},
            {"value": "low pitch", "zh": "低音调", "label": "低音调 (low)"},
            {"value": "moderate pitch", "zh": "中音调", "label": "中音调 (moderate)"},
            {"value": "high pitch", "zh": "高音调", "label": "高音调 (high)"},
            {"value": "very high pitch", "zh": "极高音调", "label": "极高音调 (very high)"},
        ],
    },
    {
        "key": "style",
        "label": "风格",
        "en_label": "Style",
        "options": [
            {"value": "whisper", "zh": "耳语", "label": "耳语 (whisper)"},
        ],
    },
    {
        "key": "accent",
        "label": "英文口音",
        "en_label": "English Accent",
        "hint": "仅英文文本生效，不可与中文方言同选",
        "options": [
            {"value": "american accent", "zh": "美式口音", "label": "美式 (american accent)"},
            {"value": "british accent", "zh": "英式口音", "label": "英式 (british accent)"},
            {"value": "australian accent", "zh": "澳式口音", "label": "澳式 (australian accent)"},
            {"value": "canadian accent", "zh": "加式口音", "label": "加式 (canadian accent)"},
            {"value": "indian accent", "zh": "印度口音", "label": "印度 (indian accent)"},
            {"value": "chinese accent", "zh": "中式口音", "label": "中式 (chinese accent)"},
            {"value": "japanese accent", "zh": "日式口音", "label": "日式 (japanese accent)"},
            {"value": "korean accent", "zh": "韩式口音", "label": "韩式 (korean accent)"},
            {"value": "russian accent", "zh": "俄式口音", "label": "俄式 (russian accent)"},
            {"value": "portuguese accent", "zh": "葡式口音", "label": "葡式 (portuguese accent)"},
        ],
    },
    {
        "key": "dialect",
        "label": "中文方言",
        "en_label": "Chinese Dialect",
        "hint": "仅中文文本生效，不可与英文口音同选",
        "options": [
            {"value": "四川话", "zh": "四川话", "label": "四川话"},
            {"value": "东北话", "zh": "东北话", "label": "东北话"},
            {"value": "河南话", "zh": "河南话", "label": "河南话"},
            {"value": "陕西话", "zh": "陕西话", "label": "陕西话"},
            {"value": "贵州话", "zh": "贵州话", "label": "贵州话"},
            {"value": "云南话", "zh": "云南话", "label": "云南话"},
            {"value": "桂林话", "zh": "桂林话", "label": "桂林话"},
            {"value": "济南话", "zh": "济南话", "label": "济南话"},
            {"value": "石家庄话", "zh": "石家庄话", "label": "石家庄话"},
            {"value": "甘肃话", "zh": "甘肃话", "label": "甘肃话"},
            {"value": "宁夏话", "zh": "宁夏话", "label": "宁夏话"},
            {"value": "青岛话", "zh": "青岛话", "label": "青岛话"},
        ],
    },
]

OMNIVOICE_NONVERBAL_TAGS: List[Dict[str, str]] = [
    {"tag": "[laughter]", "label": "笑声"},
    {"tag": "[sigh]", "label": "叹气"},
    {"tag": "[confirmation-en]", "label": "嗯 (肯定)"},
    {"tag": "[question-en]", "label": "嗯? (疑问)"},
    {"tag": "[question-ah]", "label": "啊? (疑问)"},
    {"tag": "[question-oh]", "label": "哦? (疑问)"},
    {"tag": "[question-ei]", "label": "诶? (疑问)"},
    {"tag": "[question-yi]", "label": "咦? (疑问)"},
    {"tag": "[surprise-ah]", "label": "啊! (惊讶)"},
    {"tag": "[surprise-oh]", "label": "哦! (惊讶)"},
    {"tag": "[surprise-wa]", "label": "哇! (惊讶)"},
    {"tag": "[surprise-yo]", "label": "哟! (惊讶)"},
    {"tag": "[dissatisfaction-hnn]", "label": "哼 (不满)"},
]

OMNIVOICE_COMMON_LANGUAGES: List[Dict[str, str]] = [
    {"code": "", "name": "Auto", "label": "自动识别 (Auto)"},
    {"code": "zh", "name": "Chinese", "label": "中文 / 普通话 (zh)"},
    {"code": "yue", "name": "Cantonese", "label": "粤语 / Cantonese (yue)"},
    {"code": "nan", "name": "Min Nan Chinese", "label": "闽南语 / Min Nan (nan)"},
    {"code": "en", "name": "English", "label": "英语 / English (en)"},
    {"code": "ja", "name": "Japanese", "label": "日语 / Japanese (ja)"},
    {"code": "ko", "name": "Korean", "label": "韩语 / Korean (ko)"},
    {"code": "fr", "name": "French", "label": "法语 / French (fr)"},
    {"code": "de", "name": "German", "label": "德语 / German (de)"},
    {"code": "es", "name": "Spanish", "label": "西班牙语 / Spanish (es)"},
    {"code": "ru", "name": "Russian", "label": "俄语 / Russian (ru)"},
    {"code": "it", "name": "Italian", "label": "意大利语 / Italian (it)"},
    {"code": "pt", "name": "Portuguese", "label": "葡萄牙语 / Portuguese (pt)"},
    {"code": "arb", "name": "Standard Arabic", "label": "阿拉伯语 / Arabic (arb)"},
    {"code": "hi", "name": "Hindi", "label": "印地语 / Hindi (hi)"},
    {"code": "th", "name": "Thai", "label": "泰语 / Thai (th)"},
    {"code": "vi", "name": "Vietnamese", "label": "越南语 / Vietnamese (vi)"},
    {"code": "id", "name": "Indonesian", "label": "印尼语 / Indonesian (id)"},
    {"code": "tr", "name": "Turkish", "label": "土耳其语 / Turkish (tr)"},
    {"code": "nl", "name": "Dutch", "label": "荷兰语 / Dutch (nl)"},
    {"code": "pl", "name": "Polish", "label": "波兰语 / Polish (pl)"},
    {"code": "uk", "name": "Ukrainian", "label": "乌克兰语 / Ukrainian (uk)"},
    {"code": "sv", "name": "Swedish", "label": "瑞典语 / Swedish (sv)"},
    {"code": "bo", "name": "Tibetan", "label": "藏语 / Tibetan (bo)"},
    {"code": "ug", "name": "Uighur", "label": "维吾尔语 / Uighur (ug)"},
]


def get_builtin_voice(voice_id: str) -> Optional[Dict[str, Any]]:
    for item in BUILTIN_VOICES:
        if item["id"] == voice_id:
            return item
    return None


def get_omnivoice_all_languages() -> List[Dict[str, str]]:
    """Return all 600+ OmniVoice supported languages sorted by display name."""
    try:
        from omnivoice.utils.lang_map import LANG_NAME_TO_ID, lang_display_name

        items = [
            {
                "code": code,
                "name": lang_display_name(name),
                "label": f"{lang_display_name(name)} ({code})",
            }
            for name, code in LANG_NAME_TO_ID.items()
        ]
        items.sort(key=lambda x: x["name"].lower())
        return items
    except Exception:
        return [item for item in OMNIVOICE_COMMON_LANGUAGES if item["code"]]
