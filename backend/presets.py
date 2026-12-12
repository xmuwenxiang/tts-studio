"""Built-in voice design presets and OpenAI voice alias mappings for VoxCPM2."""

from __future__ import annotations

from typing import Dict, List, Optional

BUILTIN_VOICES: List[Dict] = [
    {
        "id": "preset-gentle-female",
        "name": "温柔知性女声",
        "type": "preset",
        "category": "中文",
        "description": "年轻女性，声音温柔清澈，语速适中，吐字清晰自然，富有亲和力",
        "tags": ["中文", "女声", "温柔", "日常"],
        "sample_text": "你好，欢迎使用 VoxCPM2 本地语音合成工作台，我可以为你呈现自然流畅的中文语音。",
    },
    {
        "id": "preset-warm-male",
        "name": "沉稳磁性男声",
        "type": "preset",
        "category": "中文",
        "description": "青年至中年男性，嗓音低沉温暖，富有磁性，语调沉稳从容",
        "tags": ["中文", "男声", "沉稳", "旁白"],
        "sample_text": "夜色渐深，城市的灯光在窗外静静闪烁，故事正从这一刻缓缓展开。",
    },
    {
        "id": "preset-news-anchor",
        "name": "新闻播音主持",
        "type": "preset",
        "category": "中文",
        "description": "专业新闻主播女声，发音标准字正腔圆，节奏明快，端庄大气",
        "tags": ["中文", "播音", "专业", "资讯"],
        "sample_text": "各位观众大家好，欢迎收看今天的科技早报。本地端侧大模型推理能力正在迈入全新阶段。",
    },
    {
        "id": "preset-energetic-youth",
        "name": "元气活力少女",
        "type": "preset",
        "category": "中文",
        "description": "活泼开朗的年轻女生，声音甜美清脆，语速偏快，充满热情和朝气",
        "tags": ["中文", "女声", "活泼", "短视频"],
        "sample_text": "哇，这也太酷了吧！居然直接在本地电脑上就能实时合成这么逼真的声音！",
    },
    {
        "id": "preset-empress",
        "name": "深宫威严女声",
        "type": "preset",
        "category": "戏剧",
        "description": "中老年女性，声音低沉有力，语速缓慢而深思熟虑，自带威严与压迫感",
        "tags": ["中文", "戏剧", "配音", "威严"],
        "sample_text": "哀家在这深宫待了四十年，什么风浪没见过？你以为这点小事能瞒得过哀家？",
    },
    {
        "id": "preset-cantonese-male",
        "name": "地道粤语男声",
        "type": "preset",
        "category": "方言",
        "description": "粤语，中年男性，语气自然随和，地道港式口音",
        "tags": ["粤语", "方言", "男声"],
        "sample_text": "伙計，唔該一個A餐，凍奶茶少甜，多謝晒！",
    },
    {
        "id": "preset-sichuan-female",
        "name": "爽朗四川女声",
        "type": "preset",
        "category": "方言",
        "description": "四川话，年轻女性，热情爽朗，语气活泼接地气",
        "tags": ["四川话", "方言", "女声"],
        "sample_text": "走嘛，今天晚上切吃火锅，毛肚鸭肠点起，巴适得板！",
    },
    {
        "id": "preset-english-narrator",
        "name": "English Narrator",
        "type": "preset",
        "category": "English",
        "description": "Warm, articulate English male narrator with calm pacing and studio clarity",
        "tags": ["English", "Narrator", "Male", "Clear"],
        "sample_text": "Welcome to VoxCPM Studio. High-fidelity speech synthesis is now running entirely on your local Apple Silicon.",
    },
    {
        "id": "preset-english-soft-female",
        "name": "English Soft Female",
        "type": "preset",
        "category": "English",
        "description": "Young woman with a warm, gentle, conversational English voice, natural rhythm",
        "tags": ["English", "Female", "Warm"],
        "sample_text": "Hey there! Take a deep breath, relax, and let me walk you through everything step by step.",
    },
    {
        "id": "preset-japanese-female",
        "name": "日语温柔女声",
        "type": "preset",
        "category": "日本語",
        "description": "優しい声の若い日本人女性、丁寧で落ち着いた話し方",
        "tags": ["日本語", "女声", "温柔"],
        "sample_text": "こんにちは、ローカル環境で動作する音声合成スタジオへようこそ。",
    },
]

# OpenAI `/v1/audio/speech` standard voice name mappings -> VoxCPM2 voice design descriptions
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


def get_builtin_voice(voice_id: str) -> Optional[Dict]:
    for item in BUILTIN_VOICES:
        if item["id"] == voice_id:
            return item
    return None
