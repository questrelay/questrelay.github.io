"""Cross-check Forever parcels against the Classic world quest_template.

Regenerate the compact evidence table with this script and two SQLite inputs,
the CMaNGOS Classic world database and Factoruide's Forever database.
Only quest IDs and parcel item IDs are published.
"""
import argparse
import csv
import sqlite3
from pathlib import Path

TABLE = Path(__file__).with_name("forever-courier-parcels.csv")

# The item tooltips explicitly start these quests. The Forever tables omit the
# item-start relation and rely on source_item_id for the same physical copy.
ITEM_STARTERS = {78916: 209693, 79090: 211814, 79098: 211813}

# Forever enUS client quests: startItemId also occurs as a one-count item
# objective. These givers supply or return the item even when the reduced
# quest table lists only the other materials or the creature interaction.
# Excludes consumables used before delivery (e.g. the Gatehouse Shipment).
RETURNED_ITEMS = {
    55: 7297, 417: 3117, 515: 3508, 553: 3710, 611: 4027, 666: 4491,
    717: 4640, 793: 4640, 939: 11668, 974: 12472, 1435: 6436, 1804: 7006,
    1805: 7006, 2942: 9306, 2944: 9328, 2948: 9362, 2950: 9362, 2962: 9364,
    2987: 9466, 3123: 9618, 3124: 9619, 3125: 9620, 3126: 9606, 3127: 9621,
    3161: 9978, 3374: 10589, 3520: 10699, 3628: 10757, 3962: 11522, 4146: 11319,
    4492: 15722, 4734: 12286, 4962: 12647, 4963: 12646, 4971: 12627, 5088: 12785,
    5151: 12942, 5216: 13186, 5219: 13187, 5222: 13188, 5225: 13189, 5229: 13186,
    5231: 13187, 5233: 13188, 5235: 13189, 5381: 14523, 5441: 16114, 5561: 13892,
    5581: 14547, 6027: 15766, 6481: 16603, 6981: 10441, 7604: 18628, 7629: 18688,
    7640: 18752, 7643: 18753, 8309: 20453, 8481: 21144, 8924: 21946, 8966: 22049,
    8967: 22050, 8968: 22051, 8969: 22052, 9364: 23250, 78088: 209836, 78089: 209748,
    78090: 209748, 78092: 209748, 78093: 209800, 78916: 209693, 79090: 211814, 79098: 211813,
    79362: 281147, 79363: 281145, 86574: 277915, 91772: 247970, 92459: 251961, 92479: 251941,
    92481: 282416, 92482: 282421, 92483: 282422, 92484: 282418, 92485: 282420, 92532: 282419,
    92683: 253666, 92742: 254545, 92752: 254553, 92840: 254584, 95805: 277199, 95809: 270901,
    94892: 266428, 96137: 281143, 96138: 281142, 96241: 273015, 97287: 251961, 97288: 280438, 98094: 279394,
    98574: 282338, 98575: 282346, 98576: 282380, 98581: 282400, 98601: 282423,
    93976: 263973, 94891: 265837, 95293: 268824, 95296: 268811,
    86927: 235472, 91531: 10597,
}


def load():
    with TABLE.open(newline="", encoding="utf-8") as source:
        return {int(row["quest_id"]): int(row["parcel_item"]) for row in csv.DictReader(source)}


def apply(quest, source_item, starters, parcels):
    client_item = RETURNED_ITEMS.get(quest["id"])
    parcel = client_item or parcels.get(quest["id"])
    if not parcel or parcel != source_item or (quest["objectives"] and not client_item) or quest.get("unresolvedRequirements") or quest.get("routeRestriction"):
        return
    # An explicit item-start relation is a different fact from a parcel supplied
    # by the giver. Never make the latter a way to pick up a missing quest.
    if quest.get("sourceItem") == parcel and parcel not in starters and ITEM_STARTERS.get(quest["id"]) != parcel:
        quest["sourceItem"] = None
    quest["requiredParcel"] = quest["itemOnAccept"] = parcel


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--classic", type=Path, required=True)
    parser.add_argument("--forever", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=TABLE)
    args = parser.parse_args()
    with sqlite3.connect(args.classic.resolve().as_uri() + "?mode=ro", uri=True) as database:
        database.execute("ATTACH ? AS forever", (args.forever.resolve().as_uri() + "?mode=ro",))
        rows = database.execute("""
            SELECT q.id, q.source_item_id FROM forever.m_quest AS q
            JOIN main.quest_template AS c ON c.entry = q.id AND c.SrcItemId = q.source_item_id
            WHERE q.status = 'available' AND c.SrcItemId > 0 AND c.SrcItemCount = 1
              AND c.ReqItemId1 = c.SrcItemId AND c.ReqItemCount1 = 1
              AND c.ReqItemId2 = 0 AND c.ReqItemId3 = 0 AND c.ReqItemId4 = 0
              AND c.ReqCreatureOrGOId1 = 0 AND c.ReqCreatureOrGOId2 = 0
              AND c.ReqCreatureOrGOId3 = 0 AND c.ReqCreatureOrGOId4 = 0
              AND c.ReqSpellCast1 = 0 AND c.ReqSpellCast2 = 0 AND c.ReqSpellCast3 = 0 AND c.ReqSpellCast4 = 0
            ORDER BY q.id
        """)
        with args.out.open("w", newline="", encoding="utf-8") as output:
            writer = csv.writer(output, lineterminator="\n")
            writer.writerow(("quest_id", "parcel_item"))
            writer.writerows(rows)
