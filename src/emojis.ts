export interface EmojiCategory {
  id: string;
  icon: string;
  labelZh: string;
  labelEn: string;
  items: { glyph: string; keywords: string }[];
}

export const QUICK_EMOJIS = ["👍", "❤️", "😂", "🔥", "✨", "✅", "❌", "👀"] as const;

function pack(raw: string): { glyph: string; keywords: string }[] {
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const [glyph, keywords = ""] = token.split("|");
      return { glyph, keywords };
    });
}

/**
 * Full categorized macOS native Emoji library (8 categories, 400+ glyphs)
 * with Chinese & English keywords for instant filtering.
 */
export const MACOS_EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: "smileys",
    icon: "😀",
    labelZh: "表情",
    labelEn: "Smileys",
    items: pack(`
      😀|grin|笑 😃|smile|开心 😄|laugh|大笑 😁|beam|露齿 😆|xd|哈哈 😅|sweat|尴尬 😂|joy|笑哭 🤣|rofl|爆笑
      😊|blush|微笑 😇|angel|天使 🙂|slight|呵呵 🙃|upside|倒立 😉|wink|眨眼 😌|relieved|安心 😍|heart|花痴 🥰|love|喜爱
      😘|kiss|飞吻 😗|kissing 😙|kiss 😚|kiss 😋|yum|美味 😛|tongue|吐舌 😜|wink_tongue 🤪|zany|搞怪
      🤨|raised|怀疑 🧐|monocle|观察 🤓|nerd|书呆子 😎|cool|酷 🥸|disguise|伪装 🤩|star|星星眼 🥳|party|庆祝 😏|smirk|得意
      😒|unamused|无语 😞|sad|失望 😔|pensive|沉思 😟|worried|担心 😕|confused|困惑 🙁|frown ☹️|sad 😣|persevere|忍耐
      😖|confounded 😫|tired|累 😩|weary 🥺|pleading|求求 😢|cry|哭 😭|sob|大哭 😤|triumph|哼 😠|angry|生气 😡|rage|愤怒
      🤬|curse|暴怒 🤯|mindblown|炸裂 😳|flushed|脸红 🥵|hot|热 🥶|cold|冷 😱|scream|惊恐 😨|fear|害怕 😰|anxious|冷汗
      😥|sad_sweat 😓|downcast 🤗|hug|抱抱 🤔|think|思考 🤭|giggle|偷笑 🤫|shush|嘘 🤥|lie|说谎 😶|mute|沉默
      😐|neutral|面无表情 😑|expressionless 🙄|eyeroll|白眼 😬|grimace|呲牙 😮|open_mouth|惊讶 😯|hushed 😲|astonished 🥱|yawn|哈欠
      😴|sleep|睡觉 🤤|drool|流口水 😪|sleepy 😵|dizzy|晕 🤐|zip|闭嘴 🥴|woozy 🤢|nauseated|恶心 🤮|vomit|吐
      🤧|sneeze|打喷嚏 😷|mask|口罩 🤒|fever|发烧 🤕|bandage|受伤 🤑|money|发财 🤠|cowboy 😈|devil|恶魔 👿|imp
      🤡|clown|小丑 👻|ghost|幽灵 💀|skull|骷髅 👽|alien|外星人 🤖|robot|机器人 💩|poop|便便 🙈|monkey|捂眼 🙉|hear 🙊|speak
    `),
  },
  {
    id: "gestures",
    icon: "👍",
    labelZh: "手势",
    labelEn: "Gestures",
    items: pack(`
      👍|thumbsup|赞 👎|thumbsdown|踩 👌|ok|好的 🤌|pinch 🤏|tiny|一点点 ✌️|peace|耶 🤞|crossed|祈祷 🤟|love
      🤘|rock|摇滚 🤙|call|打电话 👈|left|左 👉|right|右 👆|up|上 👇|down|下 ☝️|point|一 ✋|hand|停
      🤚|raised_back 🖐️|splayed 🖖|vulcan 👋|wave|挥手 🤙|shaka 💪|muscle|加油 👏|clap|鼓掌 🙌|hooray|欢呼
      👐|open_hands 🤲|palms 🤝|handshake|握手 🙏|pray|感谢 ✍️|write|写 💅|nail 🤳|selfie 👀|eyes|看
      👁️|eye|眼睛 👅|tongue 👄|lips 🧠|brain|大脑 🫀|heart 🫁|lungs 🦷|tooth 🦴|bone
      👶|baby 🧒|child 👦|boy 👧|girl 🧑|person 👨|man 👩|woman 🧓|older 👴|grandpa 👵|grandma
      👨‍💻|dev|程序员 👩‍💻|dev|程序员 👨‍🎨|artist|设计师 👩‍🎨|artist|设计师 🚀|rocket|起飞 🏃|run|跑 💃|dance 🕺|dance
    `),
  },
  {
    id: "animals",
    icon: "🐱",
    labelZh: "自然",
    labelEn: "Nature",
    items: pack(`
      🐶|dog|狗 🐱|cat|猫 🐭|mouse|鼠 🐹|hamster|仓鼠 🐰|rabbit|兔 🦊|fox|狐狸 🐻|bear|熊 🐼|panda|熊猫
      🐻‍❄️|polar 🐨|koala|考拉 🐯|tiger|虎 🦁|lion|狮 🐮|cow|牛 🐷|pig|猪 🐸|frog|青蛙 🐵|monkey|猴
      🐔|chicken|鸡 🐧|penguin|企鹅 🐦|bird|鸟 🐤|chick 🦆|duck|鸭 🦅|eagle 🦉|owl|猫头鹰 🦇|bat|蝙蝠
      🐺|wolf 🐗|boar 🐴|horse|马 🦄|unicorn|独角兽 🐝|bee|蜜蜂 🦋|butterfly|蝴蝶 🐛|bug|虫子 🐞|ladybug|瓢虫
      🐢|turtle|乌龟 🐍|snake|蛇 🦖|dino|恐龙 🐙|octopus|章鱼 🐬|dolphin|海豚 🐳|whale|鲸鱼 🦈|shark|鲨鱼 🐠|fish|鱼
      🌸|blossom|樱花 🌹|rose|玫瑰 🌺|hibiscus 🌻|sunflower|向日葵 🌼|flower 🌷|tulip 🌱|seedling|发芽 🌲|tree|树
      🌴|palm 🌵|cactus 🍀|clover|幸运草 🍁|maple|枫叶 🍂|leaf 🍃|wind 🍄|mushroom|蘑菇 💐|bouquet
      ☀️|sun|太阳 🌤️|partly_sunny ⛅|cloudy 🌧️|rain|雨 ⛈️|storm ⚡|zap|闪电 ❄️|snow|雪 🌈|rainbow|彩虹
      🔥|fire|火 💧|drop|水 🌊|wave|海浪 ⭐|star|星星 🌟|glow|闪亮 ✨|sparkles|闪光 🌙|moon|月亮 🌍|earth|地球
    `),
  },
  {
    id: "food",
    icon: "☕",
    labelZh: "美食",
    labelEn: "Food",
    items: pack(`
      🍎|apple|苹果 🍊|orange|橘子 🍋|lemon|柠檬 🍌|banana|香蕉 🍉|watermelon|西瓜 🍇|grape|葡萄 🍓|strawberry|草莓 🍑|peach|桃子
      🍒|cherry|樱桃 🍍|pineapple 🥭|mango 🥑|avocado|牛油果 🍅|tomato 🥕|carrot 🌽|corn 🥦|broccoli
      🍞|bread|面包 🥐|croissant 🥖|baguette 🥨|pretzel 🧀|cheese|奶酪 🥚|egg 🍳|frying 🥓|bacon
      🍔|burger|汉堡 🍟|fries|薯条 🍕|pizza|披萨 🌭|hotdog 🥪|sandwich 🌮|taco 🌯|burrito 🍜|ramen|拉面
      🍝|pasta 🍣|sushi|寿司 🍤|shrimp 🥟|dumpling|饺子 🍚|rice|米饭 🍛|curry 🍱|bento 🍲|hotpot|火锅
      🍦|icecream|冰淇淋 🍩|donut|甜甜圈 🍪|cookie|饼干 🎂|cake|蛋糕 🍰|shortcake 🧁|cupcake 🍫|chocolate|巧克力 🍬|candy|糖
      ☕|coffee|咖啡 🍵|tea|茶 🧋|boba|奶茶 🥤|soda 🍺|beer|啤酒 🍻|cheers|干杯 🥂|champagne 🍷|wine|红酒
    `),
  },
  {
    id: "activities",
    icon: "🎮",
    labelZh: "活动",
    labelEn: "Activity",
    items: pack(`
      🎮|game|手柄 🕹️|joystick 🎲|dice ♟️|chess 🧩|puzzle|拼图 🎯|target|目标 🎳|bowling 🎰|slot
      ⚽|soccer|足球 🏀|basketball|篮球 🏈|football ⚾|baseball 🎾|tennis 🏐|volleyball 🏓|pingpong 🏸|badminton
      🥊|boxing 🥋|martial ⛳|golf ⛸️|skate 🎿|ski 🏂|snowboard 🏄|surf 🚴|bike
      🏆|trophy|奖杯 🥇|gold|第一 🥈|silver|第二 🥉|bronze|第三 🏅|medal 🎖️|honor 🎗️|ribbon 🎫|ticket
      🎨|art|画画 🎬|clapper|电影 🎤|mic|麦克风 🎧|headphone|耳机 🎼|music|音乐 🎹|piano 🎸|guitar 🥁|drum
      🎉|tada|庆祝 🎊|confetti 🎈|balloon|气球 🎁|gift|礼物 🎀|bow 🎄|xmas 🎃|halloween 🎆|fireworks|烟花
    `),
  },
  {
    id: "objects",
    icon: "💻",
    labelZh: "物品",
    labelEn: "Objects",
    items: pack(`
      💻|laptop|电脑 🖥️|desktop|显示器 ⌨️|keyboard|键盘 🖱️|mouse|鼠标 📱|phone|手机 📲|call ☎️|tel 🔋|battery|电池
      🔌|plug 💡|bulb|灵感 🔦|flashlight 📷|camera|相机 📸|flash|截图 📹|video|录屏 🎥|movie 📺|tv
      ⏰|alarm|闹钟 ⏱️|stopwatch|计时 ⏳|hourglass ⌚|watch 📅|calendar|日历 📆|date 📌|pin|贴图 📍|location|定位
      📎|clip 🖇️|clips 📏|ruler 📐|triangle ✂️|scissors|裁剪 📁|folder|文件夹 📂|open_folder 🗂️|dividers
      📄|doc|文档 📝|memo|笔记 ✏️|pencil|铅笔 🖊️|pen 🖍️|crayon 🔍|search|放大镜 🔎|magnifier 🔬|microscope
      🔒|lock|锁 🔓|unlock 🔑|key|钥匙 🗝️|old_key 🔨|hammer 🛠️|tools|工具 ⚙️|gear|设置 🔧|wrench
      🧲|magnet 💣|bomb 💎|gem|钻石 💰|money|钱 💳|card 🧾|receipt 📦|box|包裹 📬|mail|邮件
      ✉️|envelope 📧|email 📤|outbox 📥|inbox 📊|chart|图表 📈|up|上涨 📉|down|下跌 📋|clipboard|剪贴板
    `),
  },
  {
    id: "symbols",
    icon: "✅",
    labelZh: "符号",
    labelEn: "Symbols",
    items: pack(`
      ❤️|red_heart|红心 🧡|orange_heart 💛|yellow_heart 💚|green_heart 💙|blue_heart 💜|purple_heart 🖤|black_heart 🤍|white_heart
      💔|broken ❣️|heart_excl 💕|two_hearts 💞|revolving 💓|heartbeat 💗|growing 💖|sparkling 💘|cupid
      ✅|check|完成 ❌|cross|错误 ⭕|circle|圆 🚫|prohibited|禁止 ⛔|no_entry ❗|excl|感叹 ❓|question|问号 ‼️|double_excl
      ⚠️|warn|警告 🛑|stop|停止 ♻️|recycle ✳️|sparkle ❇️|eight 💠|diamond 🔆|bright 🔅|dim
      ➕|plus|加 ➖|minus|减 ✖️|multiply ➗|divide ♾️|infinity 💲|dollar 💱|exchange ➰|loop
      ⬆️|up|上 ⬇️|down|下 ⬅️|left|左 ➡️|right|右 ↗️|ne ↘️|se ↙️|sw ↖️|nw
      ↕️|ud ↔️|lr ↩️|undo|撤销 ↪️|redo 🔄|refresh|刷新 🔁|repeat 🔀|shuffle ▶️|play|播放
      ⏸️|pause ⏹️|stop ⏺️|record|录制 ⏭️|next ⏮️|prev ⏩|ff ⏪|rw 🔊|volume
      🔴|red|红 🟠|orange|橙 🟡|yellow|黄 🟢|green|绿 🔵|blue|蓝 🟣|purple|紫 ⚫|black|黑 ⚪|white|白
      🔺|tri_up|三角 🔻|tri_down 🔶|orange_dia 🔷|blue_dia 🟦|blue_sq 🟪|purple_sq 🟩|green_sq 🟥|red_sq
      💯|100|满分 💢|anger 💥|boom|爆炸 💫|dizzy 💦|sweat 💨|dash 🕳️|hole 💬|speech|评论
      💭|thought 🗯️|anger_bubble 🆕|new|新 🆙|up 🆒|cool 🆓|free 🆗|ok 🆘|sos
    `),
  },
  {
    id: "flags",
    icon: "🚩",
    labelZh: "旗帜",
    labelEn: "Flags",
    items: pack(`
      🏁|checkered|终点 🚩|flag|红旗 🎌|crossed 🏴|black_flag 🏳️|white_flag 🏳️‍🌈|rainbow 🏴‍☠️|pirate
      🇨🇳|cn|中国 🇭🇰|hk|香港 🇹🇼|tw|台湾 🇯🇵|jp|日本 🇰🇷|kr|韩国 🇸🇬|sg|新加坡 🇺🇸|us|美国 🇬🇧|uk|英国
      🇨🇦|ca|加拿大 🇦🇺|au|澳大利亚 🇩🇪|de|德国 🇫🇷|fr|法国 🇮🇹|it|意大利 🇪🇸|es|西班牙 🇳🇱|nl|荷兰 🇨🇭|ch|瑞士
    `),
  },
];
