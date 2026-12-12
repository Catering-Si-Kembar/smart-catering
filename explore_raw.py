import os

raw_dir = r"c:\Users\ThinkPad T14 G2\Desktop\smart-catering\data\raw"

def list_tree(dir_path, indent=0):
    for item in sorted(os.listdir(dir_path)):
        item_path = os.path.join(dir_path, item)
        prefix = f"{item}/" if os.path.isdir(item_path) else item
        print("  " * indent + prefix)
        if os.path.isdir(item_path):
            list_tree(item_path, indent + 1)

print("Directory tree of data/raw/:")
list_tree(raw_dir)