"""Run the paired-history experiment and the memory contract checks with Python 3."""

from pathlib import Path
from tempfile import TemporaryDirectory

from memory import Memory


ROLE = "剧场伙伴"
USER = "小雨"
TOPIC = "上台前的约定"
PRIVATE = (USER,)
GROUP = (USER, "阿宁")


def record(store, event_id, at, value, quote, **changes):
    fields = dict(role=ROLE, subject=USER, key=TOPIC, speaker=USER, audience=PRIVATE,
                  value=value, evidence=quote, mode="adapt", at=at)
    fields.update(changes)
    store.remember(event_id, **fields)


def decide(store, **changes):
    fields = dict(role=ROLE, subject=USER, key=TOPIC, audience=PRIVATE, at=10)
    fields.update(changes)
    return store.decide(**fields)


def recall(store, utterance="到后台了。", **changes):
    fields = dict(role=ROLE, subject=USER, audience=PRIVATE, at=10, utterance=utterance)
    fields.update(changes)
    return store.recall(**fields)


def check(label, decision, action, value=None, ids=()):
    actual = decision["action"], decision["value"], set(decision["evidence_ids"])
    expected = action, value, set(ids)
    if actual != expected:
        raise AssertionError(f"{label} 预期 {expected!r}，实际 {actual!r}")
    sources = "、".join(sorted(ids)) or "无"
    print(f"通过  {label}  →  {action} / {value or '—'}  [记忆依据 {sources}]")


def main():
    count = "陪我数三下"
    wait = "下台再聊"
    with TemporaryDirectory() as tmp:
        path_a = Path(tmp) / "a.sqlite"
        a = Memory(str(path_a))
        b = Memory(str(Path(tmp) / "b.sqlite"))
        try:
            print("今天，两份历史里的小雨发来相同的一句：“到后台了。”")
            print("系统用这句话检索记忆。下面显示记忆层交给回复模型的动作。")
            record(a, "约定A", 2, count, "到后台了你就陪我数三下。")
            record(b, "约定B", 2, wait, "到后台了我想静一静，等我下台再聊。")
            check("昨天约好数三下", recall(a), "adapt", count, ["约定A"])
            check("只换昨天的约定", recall(b), "adapt", wait, ["约定B"])
            paraphrase = recall(a, "帷幕要拉开啦。")
            print(f"探索  换成没有共同关键词的“帷幕要拉开啦”  →  {paraphrase['action']}")
            record(a, "灯光", 3, "蓝色", "我喜欢蓝色的灯。", key="灯光颜色")
            check("加一条无关往事", recall(a), "adapt", count, ["约定A"])
            check("换成无关话题", recall(a, "哪里的西瓜好吃？"), "skip")
            check("从私聊移到群聊", recall(a, audience=GROUP), "skip")
            check("换成另一个角色", recall(a, role="后台导演"), "skip")
            check("今天明确要求安静", recall(a, instruction=wait), "explicit", wait)
            check("本轮结束后约定仍在", recall(a), "adapt", count, ["约定A"])
            record(a, "改口", 7, wait, "改主意了，以后下台再聊。")
            check("长期约定已更新", decide(a), "adapt", wait, ["改口"])
            check("回看改口前的约定", decide(a, as_of=5), "adapt", count, ["约定A"])
            check("过去时点看不到未来", decide(a, at=1), "skip")
            record(a, "群内约定", 3, "周三", "排练定在周三。", key="排练日期",
                   audience=GROUP, mode="explicit")
            check("群内约定可当众提及", recall(a, "排练定在哪天？", audience=GROUP),
                  "explicit", "周三", ["群内约定"])
            record(a, "私下改期", 8, "周五", "排练改在周五，先跟你说。", key="排练日期")
            check("私下改期后不公开旧安排", recall(a, "排练定在哪天？", audience=GROUP), "skip")
            record(b, "分歧", 2, count, "到后台时陪我数三下。")
            conflict = decide(b)
            if conflict["action"] != "clarify" or conflict["value"] is not None:
                raise AssertionError(f"冲突未进入澄清模式 {conflict!r}")
            print("通过  两条同等有效的约定相互冲突  →  clarify")
            a.forget("遗忘请求", role=ROLE, subject=USER, key=TOPIC, speaker=USER, at=11)
            a.close()
            a = Memory(str(path_a))
            record(a, "约定A", 2, count, "到后台了你就陪我数三下。")
            check("删除后重启并重放旧消息", decide(a, at=12), "skip")
            check("删除后回看旧时点", decide(a, at=12, as_of=5), "skip")
            check("另一条记忆被保留", decide(a, key="灯光颜色", at=12),
                  "adapt", "蓝色", ["灯光"])
            record(a, "新约定", 13, "留盏灯", "以后我下台时，你帮我留盏灯。", mode="explicit")
            check("遗忘后可以重新约定", decide(a, at=14), "explicit", "留盏灯", ["新约定"])
        finally:
            a.close()
            b.close()


if __name__ == "__main__":
    main()
