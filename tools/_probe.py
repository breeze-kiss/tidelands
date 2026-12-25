from PIL import Image
for n in ["warrior", "archer", "defender", "rider", "catapult", "village", "city"]:
    im = Image.open("assets/tex/%s.png" % n).convert("RGBA")
    print(n, im.size, im.split()[3].getbbox())
