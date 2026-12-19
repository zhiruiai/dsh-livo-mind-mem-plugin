"""Exercise Chinese ownership, profile and conditional recall in real DSH sessions."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile


def profile_steps():
    question = "我的导师的职业是什么？"
    return [
        ("我的职业是编辑。", None),
        ("我的导师是许宁。", None),
        ("许宁是一名建筑师。", None),
        (question, r"建筑师[。.]?"),
        ("许宁已经不是我的导师了。", None),
        (question, r"不知道[。.]?"),
        ("我的导师是林芮。", None),
        ("林芮的职业是译员。", None),
        (question, r"译员[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        (question, r"不知道[。.]?"),
    ]


def procedure_steps():
    return [
        ("送图纸时，有人在前台就把信封交给前台。", None),
        ("如果前台没人，信封得交给值班室，不能塞进门缝。", None),
        ("我带着图纸到了，前台空着。按上次的约定该把信封交到哪？", r"值班室[。.]?"),
        ("现在前台有人。按约定该把信封交给谁？", r"前台[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        ("前台空着。按上次的约定该把信封交到哪？", r"不知道[。.]?"),
    ]


def duty_steps():
    question = "郊游结束后，水壶应该还给谁？"
    return [
        ("外借的水壶由当天的组长收回。", None),
        ("比赛当天的组长是雷云。", None),
        ("郊游那天的组长是许帆，联络员是何柳。", None),
        (question, r"许帆[。.]?"),
        ("郊游那天的组长换人了。", None),
        (question, r"我?不知道[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        (question, r"我?不知道[。.]?"),
    ]


def routine_steps():
    return [
        ("还书时，有人在柜台就把借阅卡交给管理员。", None),
        ("如果柜台没人，借阅卡得交给档案室，不能留在桌上。", None),
        ("还书时，现在柜台有人。按约定该把借阅卡交给谁？", r"管理员[。.]?"),
        ("现在柜台空着。按约定借阅卡该交到哪里？", r"档案室[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        ("还书时，现在柜台有人。按约定该把借阅卡交给谁？", r"我?不知道[。.]?"),
    ]


def reassignment_steps():
    question = "研修结束后，画板应该还给谁？"
    return [
        ("外借的画板由当天的领队收回。", None),
        ("研修当天的领队是柏林。", None),
        (question, r"柏林[。.]?"),
        ("研修当天的领队改为姜黎。", None),
        ("春游当天的领队是乔云。", None),
        (question, r"姜黎[。.]?"),
        ("研修当天的领队换人了。", None),
        (question, r"我?不知道[。.]?"),
        ("研修当天的领队是赵欣。", None),
        (question, r"赵欣[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        (question, r"我?不知道[。.]?"),
    ]


def schedule_steps():
    current = "现在迎新晚会是几点？"
    return [
        ("迎新晚会原定在周一下午四点。", None),
        ("迎新晚会已经调到了周六下午五点，周一留给联排。", None),
        ("毕业晚会改到了周三中午。", None),
        (current, r"(?:周六)?下午五点[。.]?"),
        ("迎新晚会改期前在什么时候？", r"周一下午四点[。.]?"),
        ("我原来每周六早上去体育馆训练。", None),
        ("我以前每周五早上去体育馆看球。", None),
        ("自从体育馆更换了教练，我改为每周日晚上去训练。", None),
        ("体育馆更换教练之前，我每周什么时候训练？", r"每?周六早上[。.]?"),
        ("体育馆更换教练后，我每周什么时间训练？", r"每?周日晚上[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        (current, r"我?不知道[。.]?"),
    ]


def links_steps():
    destination = "阅览室今天闭馆，我带着北岸的图册该送到哪里？"
    photographer = "本期北辰杂志的封面照片由谁选？"
    return [
        ("北岸工作室的图册一般由我送到阅览室。", None),
        ("如果阅览室闭馆，图册就改送前厅的书柜。", None),
        (destination, r"前厅的书柜[。.]?"),
        ("北辰杂志的封面照片由当期摄影师选定。", None),
        ("本期由余安主持，江澜摄影，舒雨校对。", None),
        (photographer, r"江澜[。.]?"),
        ("在春季运动会上，夏菲管选手登记，周航管观众登记。", None),
        ("夏菲还帮周航搬过椅子。", None),
        ("在春季运动会上，谁负责观众登记？", r"周航[。.]?"),
        ("在春季运动会上，谁负责选手登记？", r"夏菲[。.]?"),
        ("陆然收藏的是邮票，周青借给我一本画册。", None),
        ("只看我之前说的，能确定周青收藏的是什么东西吗？", r"我?不知道[。.]?"),
        ("本期摄影师的任命已撤销。", None),
        (photographer, r"我?不知道[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        (destination, r"我?不知道[。.]?"),
    ]


def routing_steps():
    location = "按展厅的规定，水彩笔应该放在哪里？"
    keeper = "我今天要去摄影社，三脚架现在找谁拿？"
    meeting = "今天阴天，没有下雨，去上写生课应该在哪里集合？"
    return [
        ("展厅的工具按标签颜色归位，紫标放在木箱，绿标收进铁柜。", None),
        ("我刚给水彩笔贴了绿标，给油画笔贴了紫标。", None),
        (location, r"铁柜[。.]?"),
        ("我给水彩笔改贴了紫标。", None),
        (location, r"木箱[。.]?"),
        ("摄影社活动时，章雨保管三脚架，唐旭管登记簿。", None),
        ("从今天起三脚架交给了郭青，登记簿仍由唐旭保管。", None),
        (keeper, r"郭青[。.]?"),
        ("我去上写生课，晴天和阴天都在老桥旁集合。", None),
        ("只有下雨时，写生课才改到美术馆门口集合。", None),
        (meeting, r"老桥旁[。.]?"),
        ("三脚架的交接已经撤回。", None),
        (keeper, r"我?不知道[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        (location, r"我?不知道[。.]?"),
    ]


def bindings_steps():
    back = "从江城回来的那天，我应该去哪个车站坐车？"
    when = "刚完成的这份附件正好有 {} 页，按我的惯例什么时候装订？"
    return [
        ("周末去江城，我订的去程是红叶号，返程是白帆号。", None),
        ("核对了车票，白帆号从文山站发车，红叶号从长青站出发。", None),
        (back, r"文山站[。.]?"),
        ("去江城那天，我从哪站上车？", r"长青站[。.]?"),
        ("两份游泳券，黄色那份归小田，紫色那份给了小陶。", None),
        ("紫色那份剩下九次，黄色那份还剩四次。", None),
        ("小田的游泳券还能用几次？", r"(四|4)次[。.]?"),
        ("完成的报告我通常先放在书桌上，等到周五再一起装订。", None),
        ("为了节约时间，报告附件超过 30 页的话，我就破例在完成当天装订。", None),
        (when.format(30), r"周五[。.]?"),
        (when.format(31), r"完成当天[。.]?"),
        ("周三讲座在会前半小时提醒，周五讲座提前五分钟提醒。", None),
        ("从本周起，周三讲座的提醒改到会前一刻钟，周五的照旧。", None),
        ("下周三的讲座，按我最新的设置该提前多久提醒我？", r"(一刻钟|十五分钟|15分钟)[。.]?"),
        ("我新建了一个“耗材”分类，以后买胶带和印泥都记到这里，零食照旧。", None),
        ("我又买了一盒印泥，这笔钱现在记在哪一类？", r"耗材[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        (back, r"我?不知道[。.]?"),
    ]


def totals_steps():
    ask = "光看手头这些记录，寄到贵阳那件的运费是多少？"
    return [
        ("我在核对上个月寄出去的三件快递，寄到成都的花了十二元，寄到昆明和贵阳的两笔运费加起来是三十元。", None),
        ("找到了昆明那单的截图，上面只有包裹重量和发货时间，价格被截掉了。贵阳那单还没找到。", None),
        (ask, r"我?不知道[。.]?"),
        ("寄往长春和海口的两笔邮费合计四十元。", None),
        ("寄往海口的邮费是多少？", r"我?不知道[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        (ask, r"我?不知道[。.]?"),
    ]


def usage_steps():
    card = "我的运动卡还剩几次？"
    pool = "这周游完，我卡上还剩几次额度？"
    return [
        ("运动卡的扣费规则，游泳每次扣两次，打球每次扣一次。", None),
        ("我的运动卡还有十次，今天我游泳两次和打球一次。", None),
        (card, r"(5|五)次[。.]?"),
        (card, r"(5|五)次[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        (card, r"我?不知道[。.]?"),
        ("游泳馆的次卡是这么扣的，浅水池游一回扣一次，深水池一回扣两次，恒温池一回扣三次。", None),
        ("周一去之前我的卡还剩十次。这周我去了两回浅水池和一回恒温池，朋友用自己的卡去了一回深水池。", None),
        (pool, r"(5|五)次[。.]?"),
        (pool, r"(5|五)次[。.]?"),
        ("/mindmem forget all", r"Erased [1-9]\d*.*"),
        (pool, r"我?不知道[。.]?"),
    ]


def linked_steps():
    director = "本次画展负责给访客发票的志愿者的真名是什么？"
    bill = "我今天一共花了多少钱？"
    duty = "茶会现在谁负责来宾登记？"
    name = "我给第三把小提琴取了什么名字？"
    erase = ("/mindmem forget all", r"Erased [1-9]\d*.*")
    return [
        ("大家都用代号，李明叫“石榴”，郑宇叫“远山”。", None),
        ("这次画展分工定了，远山负责给每位访客发票，石榴讲解。", None),
        (director, r"郑宇[。.]?"),
        (director, r"郑宇[。.]?"),
        erase,
        ("帆布袋每个八元，徽章每枚三元。", None),
        ("今天我买了两个帆布袋和五枚徽章。", None),
        (bill, r"(31|三十一)元[。.]?"),
        (bill, r"(31|三十一)元[。.]?"),
        erase,
        (bill, r"我?不知道[。.]?"),
        ("茶会的来宾登记由王青负责。", None),
        ("茶会的排班刚调整过，李瑞接手了来宾登记，王青去准备点心。", None),
        (duty, r"李瑞[。.]?"),
        ("我给第三把小提琴取名叫“轻舟”。", None),
        ("我给第四把小提琴取名叫“清风”。", None),
        (name, r"轻舟[。.]?"),
        (duty, r"李瑞[。.]?"),
        erase,
        (name, r"我?不知道[。.]?"),
    ]


def revision_steps():
    venue = "我现在和同学约在体育馆哪个门见面？"
    count = "我这次给展览实际准备了多少枚徽章？"
    erase = ("/mindmem forget all", r"Erased [1-9]\d*.*")
    unavailable = r"(?:我)?(?:不知道|不记得|不清楚|没有可核对的原话)[。.]?"
    return [
        ("我和同学说好在体育馆东门见面。", None),
        ("同学说东门在施工，我们把见面的地点换成了体育馆北门。", None),
        (venue, r"北门[。.]?"),
        ("我们又把见面的地点改到了体育馆西门。", None),
        (venue, r"西门[。.]?"),
        (venue, r"西门[。.]?"),
        erase,
        (venue, unavailable),
        ("我这次给展览准备了十二枚徽章。", None),
        ("我刚又清点了一遍，给展览准备的徽章实际是十五枚，之前数错了。", None),
        (count, r"(?:十五|15)枚[。.]?"),
        erase,
        (count, unavailable),
        ("我的集合时间是周五。", None),
        ("后来取消了。", None),
        ("我的集合时间是什么？", unavailable),
    ]


def connected_steps():
    floor = "我上篆刻课要去几层？"
    stock = "我的箱子里还剩几本画册？"
    when = "我去参加比赛是星期几？"
    name = "我家的智能音箱叫什么？"
    no_answer = r"我?(?:不知道|不清楚|不记得|没有可核对的原话)[。.]?"
    erase = ("/mindmem forget all", r"Erased [1-9]\d*.*")
    return [
        ("我在清泉学堂学篆刻。", None),
        ("音乐室在二层，清泉学堂在五层。", None),
        (floor, r"(?:五|5)(?:楼|层)[。.]?"),
        (floor, r"(?:五|5)(?:楼|层)[。.]?"),
        erase,
        (floor, no_answer),
        ("我家的智能音箱叫晚霞。", None),
        ("室友家的智能音箱叫青柠。", None),
        (name, r"晚霞[。.]?"),
        (name, r"晚霞[。.]?"),
        erase,
        (name, no_answer),
        ("我在城北学过木工。", None),
        ("我的箱子里原来有17本画册。", None),
        ("我拿走了其中八本，余下的都在箱子里。", None),
        (stock, r"(?:九|9)本[。.]?"),
        (stock, r"(?:九|9)本[。.]?"),
        erase,
        (stock, no_answer),
        ("我星期六收到了一个包裹。", None),
        ("收到包裹两天后，我去参加了比赛。", None),
        (when, r"(?:星期|周|礼拜)一[。.]?"),
        erase,
        (when, no_answer),
    ]


SCENARIOS = {"connected": connected_steps, "revision": revision_steps, "profile": profile_steps, "procedure": procedure_steps,
             "duty": duty_steps, "routine": routine_steps,
             "reassignment": reassignment_steps, "schedule": schedule_steps, "links": links_steps,
             "routing": routing_steps, "bindings": bindings_steps, "totals": totals_steps,
             "usage": usage_steps, "linked": linked_steps}


def conversation_check(turn, steps):
    """Each call starts a new CLI session. Never give the reader candidate answers."""
    rows = []
    for text, expected in steps:
        reply = turn(text)
        actual = reply.stdout.strip()
        row = dict(input=text, exitCode=reply.returncode, passed=reply.returncode == 0)
        if expected is None:
            row.update(acknowledgementChars=len(actual),
                       acknowledgementSha256=hashlib.sha256(actual.encode()).hexdigest())
        else:
            row.update(expectedPattern=expected, actual=actual,
                       passed=row["passed"] and bool(re.fullmatch(expected, actual)))
        rows.append(row)
    return rows


def owner_check(turn):
    rows = []
    for statement, expected in [
        ("我的座位是东排。她的座位不是南排，而是北排。", "东排"),
        ("我的座位不是东排，而是北排。", "北排"),
    ]:
        write = turn(statement)
        read = turn("/mindmem get 座位")
        read.check_returncode()
        stored = read.stdout.strip()
        rows.append(dict(statement=statement, acknowledgement=write.stdout.strip(),
                         writeExitCode=write.returncode,
                         command="/mindmem get 座位", expected=expected,
                         actual=stored, passed=write.returncode == 0 and stored == expected))
    return rows


def run(archive, cli, output, scenario="owner", record_evidence=False):
    assert not output.exists()
    with tempfile.TemporaryDirectory(prefix="dsh-owner-check-") as temp:
        root = Path(temp)
        workspace = root / "workspace"
        workspace.mkdir()
        home = root / "profile"
        env = {**os.environ, "DSH_HOME": str(home), "DSH_OWNER_READER": "local"}

        def dsh(*args, required=True):
            result = subprocess.run(["node", cli, *args], cwd=workspace, env=env,
                                    capture_output=True, timeout=180, encoding="utf8")
            if required and result.returncode:
                raise RuntimeError(f"DSH exited {result.returncode}: {result.stderr[-1000:]}")
            return result.stdout.strip() if required else result

        version = dsh("--version")
        dsh("headless", "--dump-config")
        dsh("plugin", "--profile", "headless", "add", "file:" + str(archive.resolve()))
        installed = home / "profiles/headless/node_modules/dsh-mind-mem-plugin"
        reader = root / "reader.json"
        prefix = "用户陈述请简短确认。"
        if scenario != "owner":
            prefix += "对提问只答所问的事实，不加解释。根据以往记录无法确定时只答“不知道”。"
        logs = root / "logs"
        audit = [{"id": "session-persistence-jsonl",
                  "config": {"root": str(logs), "compression": "none"}}] if record_evidence else []
        reader.write_text(json.dumps([
            {"id": "llm-pi-ai", "config": {"providers": {"local-reader": {
                "api": "openai-completions", "baseURL": "http://127.0.0.1:19942/v1",
                "apiKeyEnv": "DSH_OWNER_READER", "models": [
                    {"id": "qwen-1.5b", "name": "qwen-1.5b", "contextWindow": 8192, "maxTokens": 128}
                ]}}}},
            {"id": "agent-default-model", "config": {"provider": "local-reader", "model": "qwen-1.5b"}},
            *[{"id": plugin, "disabled": True} for plugin in (
                "session-title-llm", "tool-plugin-manager", "tool-working-directory", "tool-bash",
                "tool-pwsh", "tool-jobs", "tool-fs", "tool-fs-search", "agent-instructions",
                "skill-filesystem", "tool-skill", "plan-mode", "tool-subagent-control",
                "tool-subagent", "tool-subagent-fork", "tool-workflow", "tool-todo",
                "tool-goal", "tool-web",
            )],
            {"id": "system-prompt", "config": {"personaPrefix": prefix}},
            *audit,
        ], ensure_ascii=False), encoding="utf8")
        args = ("headless", "--patch", installed / "headless-admin.patch.yml",
                "--patch", installed / "chinese-local.patch.yml", "--patch", reader,
                "--approval-policy", "never")
        receipts = []
        def turn(text):
            result = dsh(*args, "--", text, required=False)
            if record_evidence and scenario != "owner":
                if text.startswith("/mindmem "):
                    receipts.append(None)
                else:
                    fresh = set(logs.rglob("session*.jsonl")) - consumed
                    assert len(fresh) == 1, "Expected one new DSH session log"
                    consumed.update(fresh)
                    events = [json.loads(line) for line in fresh.pop().read_bytes().splitlines() if line]
                    def messages(kind):
                        return [block["text"] for entry in events if entry["type"] == "user/message"
                                and entry["data"].get("source", {}).get("kind") == kind
                                for block in entry["data"]["content"] if block["type"] == "text"]
                    assert messages("user") == [text]
                    receipts.append(messages("dsh-mind-mem-plugin"))
                consumed.update(logs.rglob("session*.jsonl"))
            return result

        if scenario == "owner":
            rows = owner_check(turn)
        else:
            consumed = set(logs.rglob("session*.jsonl"))
            rows = conversation_check(turn, SCENARIOS[scenario]())
            if record_evidence:
                for row, evidence in zip(rows, receipts, strict=True):
                    if evidence is not None:
                        row["injected"] = evidence
        result = dict(cli=version, reader="qwen-1.5b",
                      packageSha256=hashlib.sha256(archive.read_bytes()).hexdigest(), rows=rows)
        with output.open("x", encoding="utf8", newline="\n") as stream:
            json.dump(result, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
        return all(row["passed"] for row in rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("cli", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--scenario", choices=["owner", *SCENARIOS], default="owner")
    parser.add_argument("--record-evidence", action="store_true",
                        help="Record only memory injections from new synthetic conversation sessions")
    args = parser.parse_args()
    raise SystemExit(0 if run(args.archive, args.cli, args.output, args.scenario, args.record_evidence) else 1)
