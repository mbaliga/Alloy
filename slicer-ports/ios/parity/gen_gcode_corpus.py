#!/usr/bin/env python3
"""Deterministic G-code corpus for Java<->Swift GcodeSafetyValidator parity.
Writes one case per line: strict(0/1, 2 for a P1S) <TAB> hex(utf-8 bytes of gcode)."""
import json, os, random, re, sys
random.seed(20261117)
base = ["G28","G90","G91","M82","M83","M104 S0","M104 S200","M140 S0","M140 S60","G92 E0",
 "G1 X10 Y10 E0.4","G1 X{} Y{} E{}","G0 X{} Y{}","G1 Z{}","G2 X{} Y{} I{} J{} E0.3","G3 X{} Y{} I{} J{} E0.3",
 "G2 X{} Y{} R{}","; G90","(M83) G1 X1","N5 G1 X3 Y4 E1*55","g1 x3 y4 e1","G1 X5. Y5. E1","G1 X1e1 Y.5 E+.2",
 "G1X5 Y5 E1","M104 S 0","M104S0","  G1   X7   Y8   E.5  ","G28 X","G28 Z","G92 X5 Y5","G1 X-3 Y-3 E1","G1 X1e Y2 E1",
 "G1 F3000","T0","M104 S0.00001","M104 S1e-9","G3 X1 Y1 I0 J0","G1 X999999999 Y1 E1","G1 X5 E1 ;X999"]
def num(): return random.choice(["0","5","10.5","90","170","179.9","180.4","180.6","200","-0.4","-0.6","1e1","0.25",".5","3."])
def line():
    t=random.choice(base)
    while "{}" in t: t=t.replace("{}",num(),1)
    return t
out=[]
for k in range(1500):
    n=random.randint(1,14)
    ls=[line() for _ in range(n)]
    if random.random()<0.6: ls=["G28","G90","M83","G1 Z0.2"]+ls
    if random.random()<0.6: ls+=["M104 S0","M140 S0"]
    sep=random.choice(["\n","\n","\r\n"])
    g=sep.join(ls)+random.choice(["","\n"])
    out.append((random.randint(0,1),g))
# Whole prints with one thing changed: heat, homing and the amount of plastic.
heat=["M104 S{}","M109 S{}","M109 R{}","M140 S{}","M190 S{}","M190","M109","M104","M140"]
def temp(): return random.choice(["0","0.00001","-5","60","80","81","95","121","130","143","149","150","170","220","260","299","301","390","1e3"])
for k in range(900):
    x=y=20.0; ls=["M140 S60","M104 S220","M190 S60","M109 S220","G28",random.choice(["G90\nM83","G90\nM82"]),"G92 E0","G1 Z0.2 F720"]
    absolute="M82" in ls[5]; e=0.0
    for n in range(random.randint(2,9)):
        nx,ny=random.choice([(20.0,90.0),(90.0,20.0),(60.0,60.0),(30.5,31.25)])
        amount=random.choice([0.5,1.0,2.5,2.5,2.5,6.0,24.0,90.0]) ; e+=amount
        shape=random.choice(["G1 X%g Y%g E%.4f"]*4+["G3 X%g Y%g I10 J0 E%.4f","G2 X%g Y%g I-7.5 J3 E%.4f"])
        if random.random()<0.1: nx,ny=x,y
        ls.append(shape%(nx,ny,e if absolute else amount)); x,y=nx,ny
    ls+=["G1 Z10 F600","M104 S0","M140 S0"]
    for n in range(random.choice([0,1,1,2])):
        change=random.random()
        if change<0.5: ls.insert(random.randint(0,len(ls)),random.choice(heat).replace("{}",temp()))
        elif change<0.75: ls.pop(random.randrange(len(ls)))
        else: ls.append(ls.pop(random.randrange(len(ls))))
    out.append((1 if random.random()<0.9 else 0,"\n".join(ls)+"\n"))
# Where the first line lies: on the plate, at the limit, above it, and after a lift or a purge line.
for k in range(220):
    height=random.choice(["0","0.2","0.28","1","1.04","1.05","1.06","1.2","5.2","30.2"])
    ls=["M140 S60","M104 S220","M190 S60","M109 S220","G28","G90","M83"]
    way=random.random()
    if way<0.2: ls+=["G91","G1 Z%s F600"%height,"G90"]
    elif way<0.4: ls+=["G1 Z12 F600","G1 E3 F300","G1 X30 Y30 F9000","G1 Z%s F600"%height]
    elif way<0.5: ls+=["G1 X40 Y5 Z%s E2 F600"%height]
    elif way<0.6: ls+=["G1 Z0.2 F600","G1 X40 Y5 E2 F600","G1 Z%s F600"%height]
    else: ls+=["G1 Z%s F600"%height]
    ls+=["G1 X90 Y20 E2.5","G1 X90 Y90 E2.5","G1 Z40 F600","M104 S0","M140 S0"]
    out.append((1 if random.random()<0.95 else 0,"\n".join(ls)+"\n"))
# Moves beside the plate: purging, wiping and parking, before and after the first line, at every edge of what the head of an A1 mini reaches.
edges=["-14","-13.56","-13.54","-13.5","-5","-4.1","-4.04","-4","-0.6","-0.4","0","25","90","179","180.4","180.6","185","186","186.04","186.1","187","187.04","187.1","188"]
for k in range(1200):
    ls=["M140 S60","M104 S220","M190 S60","M109 S220","G28","G90","M83"]
    printed=False; body=[]
    for n in range(random.randint(1,8)):
        way=random.random(); x,y=random.choice(edges),random.choice(edges); near=random.choice(["-4","-2.5","185","90"])
        if way<0.3: body.append("G0 X%s Y%s F9000"%(x,y))
        elif way<0.45: body.append("G1 Z%s F600"%random.choice(["0.2","0.3","5","-0.4","-0.6","-1.01","-1.05","-1.1","-2"]))
        elif way<0.6: body+=["G0 X68 Y%s F9000"%near,"G0 Z0.3","G0 X%s Y%s E%s"%(random.choice(["88","113","186","-13"]),random.choice([near,near,"20"]),random.choice(["1","10"]))]
        elif way<0.7: body+=["G0 X%s Y%s"%random.choice([("85","185"),("-5","90"),("90","-3"),("90","90")]),"G91","%s I1 J0 X2 Y0%s"%(random.choice(["G2","G3"]),random.choice([""," E0.1"])),"%s I-0.75 J0 X-1.5"%random.choice(["G2","G3"]),"G1 X%s"%random.choice(["-30","1","27"]),"G90"]
        elif way<0.85: body+=["G0 X20 Y20","G1 Z0.2","G1 X%s Y20 E2.5"%random.choice(["90","180.4","181","-5"])]
        else: body.append("G1 X%s Y%s E%s"%(x,y,random.choice(["1","2","-0.8"])))
    ls+=body+random.choice([[],["G1 Z5","G0 X20 Y20","G1 Z0.2","G1 X20 Y90 E2.5"]])+["G1 Z40 F600","M104 S0","M140 S0"]
    out.append((1 if random.random()<0.95 else 0,"\n".join(ls)+"\n"))
# The start, layer and end G-code of a real export for the A1 mini, with its placeholders filled in, whole and with a line left out or moved.
export=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"../../../android/app/src/androidTest/assets/profiles/g3-bambu-a1mini-project-settings.json")))
def own(key):
    code=export[key]; code=code[0] if isinstance(code,list) else code
    code="\n".join(l.split(";")[0].rstrip() for l in code.split("\n") if not re.match(r"\s*\{(if|elsif|else|endif)",l))
    code=code.replace("[bed_temperature_initial_layer_single]","65")
    code=re.sub(r"[\[{]nozzle_temperature[^}\]]*(\[[^\]]*\])?(-\d+)?[}\]]","200",code)
    code=re.sub(r"\{first_layer_center[^}]*\}","90",code); code=re.sub(r"\{max_layer_z *\+ *[\d.]+\}","20.4",code)
    return [l for l in re.sub(r"\{[^}]*\}","600",re.sub(r"S\{flush[^}]*\}","S240",code)).split("\n") if l.strip()]
whole=own("machine_start_gcode")+["G1 Z0.2 F720","G0 X60 Y60 F9000","G1 X90 Y60 E1","G1 X90 Y90 E1","G1 Z0.4 F720","G1 X60 Y90 E1"]+own("time_lapse_gcode")+["G1 Z0.6 F720","G0 X60 Y90 F9000","G1 X60 Y60 E1"]+own("machine_end_gcode")
out.append((1,"\n".join(whole)+"\n"))
for k in range(12):
    ls=list(whole)
    if k%2: ls.pop(random.randrange(len(ls)))
    else: ls.insert(random.randrange(len(ls)),ls.pop(random.randrange(len(ls))))
    out.append((1,"\n".join(ls)+"\n"))
for strict in (0,1):
    out.append((strict,"G28\nG90\nM83\nG1 Z0.2\nG1 X10 Y90\nG3 X90 Y90 I40 J0 E0.4\nM104 S0\nM140 S0\n"))
    out.append((strict,"G28\nG90\nM83\nG1 Z0.2\nG1 X10 Y110\nG2 X170 Y110 I80 J0 E0.4\nM104 S0\nM140 S0\n"))
    out.append((strict,"N1 G90*11\nM83\nG1 X1 Y1 E0.25\nM104 S0\n"))
    out.append((strict,"\n\n  \n"))
# Lines and arcs in, along and around the front left corner of a P1S, which it keeps free; on an A1 mini they are ordinary.
corner=["-0.4","0","5","9","17","17.4","17.6","18","18.5","27","27.4","27.6","28","30","60"]
for k in range(500):
    ls=["M140 S60","M104 S220","M190 S60","M109 S220","G28","G90","M83","G0 X%s Y%s F9000"%(random.choice(corner),random.choice(corner)),"G1 Z0.2 F600"]
    for n in range(random.randint(1,4)):
        way=random.random(); x,y=random.choice(corner),random.choice(corner)
        if way<0.55: ls.append("G1 X%s Y%s E%s"%(x,y,random.choice(["1","2","-0.8"])))
        elif way<0.7: ls.append("G0 X%s Y%s"%(x,y))
        elif way<0.8: ls+=["G0 X40 Y%s"%random.choice(["10","27","40"]),"%s X40 I%s J0 E2"%(random.choice(["G2","G3"]),random.choice(["-10","-11.3","-20","15"]))]
        elif way<0.9: ls+=["G0 X30 Y5","%s X5 Y35 I%s J%s E2"%(random.choice(["G2","G3"]),*random.choice([("-25","5"),("5","30"),("0","35")]))]
        else: ls+=["G91","G1 X%s Y%s E1"%(random.choice(["-12","12"]),random.choice(["-12","12"])),"G90"]
    out.append((random.choice([2,2,2,1]),"\n".join(ls+["G1 Z40 F600","M104 S0","M140 S0"])+"\n"))
# The same command written in other ways, lines that a printer may read and this check cannot, macros and variants it leaves alone, and turns.
def compact(l): return l.replace(" ","")
def zeros(l): return re.sub(r"^([GMT])(\d+)",r"\g<1>0\2",l)
odd=["G1X260Y90E3","G01 X260 Y90 E3","g01x260y90e3","N10G1X260Y90E3","G1 X260Y90 E3","G1.0 X260 Y90 E3","G1. X260 Y90 E3","G1.5 X260 Y90 E3","G01.2X5","G1,X260 Y90 E3","G1-5",
 "G-1 X5","G:1","X260 Y90 E3","X.5","Z_UP X5","N7 Y260","N7","T0","T00","T1000","T0:1","T?","T1_LOAD X5","TIMELAPSE_FRAME","MOVE_TO X260","M1002 gcode_claim_action : 2","M1002 judge_flag g29_before_print_flag",
 "G29.1 Z-0.02","G29.10Z1","M201.2 K1 L1","M9833.2","G2814 Z0.32","G392 S0","G38.2 Z-5","M400 U1","M620 S0A","M621 S0A","M622.1 S1","M73 P0 R10","M117 E1 at X260","M83_ABS","G20","G21","G020",
 "M104S0","M0104 S0","M104 S1e3","M140 S1E2","M109S220","M104 T0 S230","G28X","G028","G92E0","G92.1","G1 X1e1 Y20","G1 X20 Y20 E1e1","G1 X20Y30E1E2","G1 X20 Y20E.5","G1\tX20\tY30\tE1","G\t1 X260 E2",
 "G2 X60 Y60 I10 E1","G3 X60 Y60 J10 E1","G2 X60 Y60 E1","G2 I60 J0 E9","G3 I60 E9","G2 X60 Y60 I60 J0 E9","G2 X60 Y60 I160 J0 E9","G3 J-70","G2 I5 J5","G3 Z0.6 I1.217 J0 P1 F60000","G2 Z9 I0 J4 P1","G3 I3 J0 R3 E1"]
for k in range(700):
    ls=["M140 S60","M104 S220","M190 S60","M109 S220","G28","G90","M83","G1 Z0.2 F600","G0 X%s Y%s F9000"%(random.choice(["1","60","60","160","179"]),random.choice(["1","60","60","90"])),"G1 X60 Y60 E1"]
    if k<len(odd)*3: ls.insert(random.choice([10,10,9,8]),odd[k%len(odd)])
    else:
        for n in range(random.randint(1,4)): ls.insert(random.randint(7,len(ls)),random.choice(odd))
    ls+=["G1 X60 Y60.5 E1","G1 Z40 F600","M104 S0","M140 S0"]
    if random.random()<0.3: ls=[random.choice([compact,zeros,lambda l:compact(zeros(l)),str.lower])(l) for l in ls]
    out.append((random.choice([1,1,1,2,0]),"\n".join(ls)+"\n"))
# Where the head is: places given another number, one axis homed at a time, motors let go, lines in the plate and more or less flow.
place=["G92 X0","G92 Y0","G92 X0 Y0","G92 Z0","G92 Z100","G92 Z0.2","G92 X90 Y90 Z5 E3","G92","G92 E0","G92 F3","G92 X-20","G28","G28 X","G28 Y","G28 Z","G28 X Y","G28 X0 Y0","G28 Z P0 T300","G28 T145","G28 W",
 "M18","M84","M84 S0","M84 S600","M84 E","M84 X Y E","M18 X Y Z","M221 S900","M221 S95","M221 S0","M221 S100","M221 Z0","M221 S","G91","G90","G380 S3 Z-5 F1200",
 "G1 Z0","G1 Z-0.45","G1 Z0.01","G1 Z0.011","G1 Z0.05","G1 Z5","G1 X20","G1 X170 Y50","G1 X100 Y100 E2","G1 X40 Y50 E2","G1 X60 Y60 Z0.2 E1","G1 X60 Y60 Z0 E1"]
for k in range(700):
    home=random.choice([["G28"],["G28"],["G28"],["G28 X"],["G28 X","G28 Z P0 T300"],["G28 X Y","G28 Z"],[]])
    ls=["M140 S60","M104 S220","M190 S60","M109 S220"]+home+["G90","M83"]+random.choice([["G1 Z0.2 F600"],["G1 Z0.2 F600"],[],["G92 X0 Y0"]])
    ls+=["G1 X60 Y60 F9000","G1 X90 Y60 E1"]
    for n in range(random.randint(1,4)): ls.insert(random.randint(4,len(ls)),random.choice(place))
    ls+=random.choice([["G1 X60 Y90 E1"],["G1 X100 Y60 E2","G1 X60 Y60 E8"]])+["G90","G1 Z40 F600","M104 S0","M140 S0","M84"]
    out.append((random.choice([1,1,1,2,0]),"\n".join(ls)+"\n"))
# Plastic pushed out while the head stands still: after pulling it back, before the first line, beside the plate, high above it and in the middle of a print.
still=["G1 E500 F300","G1 E%s"]+["G1 E%s"]*5+["G1 Z0.4 E%s","G1 Z20","G1 Z2.1","G1 Z2.3","G0 X60.5 Y60","G0 X-13 Y60","G0 X190 Y60","G0 X60 Y60","G1 X90 Y60 E1","G1 X90 Y60 E-3","M82","M83","G92 E0","M221 S200","M221 S100"]
for k in range(500):
    ls=["M140 S60","M104 S220","M190 S60","M109 S220","G28","G90","M83","G1 Z0.2 F600","G0 X60 Y60 F9000","G1 X90 Y60 E1"]
    first=random.choice([7,10,10,10,10])
    for n in range(random.randint(1,7)):
        l=random.choice(still)
        ls.insert(random.randint(first,len(ls)),l.replace("%s",random.choice(["-0.8","-2","-12","-60","0.8","2","4","9.9","10","10.1","12","30","60","99","101"])))
    ls+=["G1 X60 Y60 E1","G1 Z40 F600","M104 S0","M140 S0"]
    out.append((random.choice([1,1,1,2,0]),"\n".join(ls)+"\n"))
# Every way to end a line: a printer takes a carriage return alone as an end too, so nothing may hide behind one.
for k in range(200):
    ls=["M140 S60","M104 S220 ; hot","M190 S60","M109 S220","G28","G90","M83","G1 Z0.2 F600","; to the side","G1 X60 Y60 F9000","G1 X90 Y60 E1","(a word) G1 X60 Y90 E1","","G1 Z40 F600","M104 S0","M140 S0"]
    ls.insert(random.randint(7,len(ls)),random.choice(["G1 X999","; G1 X999","G1 X-3 Y-3 E1","G1 Y90","G20"]))
    ends=random.choice([["\r"],["\r"],["\n","\r","\r\n"],["\n\r","\r\r","\r\n"]])
    out.append((random.choice([1,1,1,2,0]),"".join(l+random.choice(ends) for l in ls)))
with open(sys.argv[1],"w") as f:
    for s,g in out: f.write(f"{s}\t{g.encode().hex()}\n")
print(len(out),"cases")
