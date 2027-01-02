# What Alloy's help says

The words of **Learn** and **Something went wrong**, as they stand in the app. They are kept in
`app/src/main/assets/learn/catalog-v1.json`; the articles below are made from it with
`python3 ci/validate_learning_assets.py --write`, and the same script fails when the two differ.

## How it is written

- For somebody with a print that has just failed: what you see, the likely cause, what to try. Short sentences, everyday words.
- A likely cause is called likely. Alloy cannot see the printer, so it never says what is wrong with it.
- Every page that carries **Stop first** tells how to stop before anything else, and only where that is safe.
- No page tells a reader to touch hot or moving parts, to push an axis, to open electrical parts, to get around a safety check, or to
  print with a file that is not approved.
- Buttons and pages are called what they are called in the app.
- Words of the test bench stay out of it. The script above has the list.
- What a printer takes comes from the list of materials, which names its source and the day it was read.

<!-- articles: made from the catalogue -->

## Start here

### Your first print

`start-safely`

Open a model, stand it well on the plate, slice it, and look through the layers. Nothing on this page needs a printer, so take your time. Files from this version are for looking and planning: sending to a printer stays locked until the slicing engine is approved for printing.

1. Choose your printer under Printer profile in the menu, and your material in the recipe.
2. Open a model from the Library, or a file of your own.
3. Tap Slice, then move the slider to look through the layers.
4. When you print, with Alloy or any other slicer, stay near the printer for the first layer. Most prints that fail do so there.

Alloy cannot see your printer, your plate or your room. Check that the plate is clean and that nothing flammable is near the printer.

### Open a model

`start-import`

Alloy opens STL, OBJ and 3MF files; STEP files only where this version has the full engine. A file that opens can still be too small, too large or full of holes, so look at the size first.

1. Tap Library and choose a model, or Add a file for one of your own.
2. Read the size below the view. A model that is 25 times too small was drawn in inches.
3. If the size is wrong, tap Prepare and Size by a measure.
4. Keep the original file. You need it if you want to change the design.

Under More, Parts tells whether the model has holes, and repairs small ones.

### Put it on the plate

`start-place`

The model has to stand inside the plate that is drawn below it, on a side that is wide and flat. A part that hangs over the edge cannot be printed.

1. Tap Prepare to turn, tilt or resize the model. Best side down finds the side that needs the least support.
2. With several parts, tap Arrange parts to lay them side by side. Those that have no room can go on new plates.
3. On a P1S, leave the front left corner of the plate free: the printer cannot print there.
4. Undo takes back any change to the model, and History goes back further. The recipe is not in it: change that back in the recipe.

The drawing shows the size your printer has in Alloy. Clips, tools or an old print on the real plate are not in it.

### Match the recipe to your printer

`start-recipe`

The recipe tells the printer how hot, how fast and how thick to print. It only works when it names the printer, nozzle, plate and filament that are really there.

1. Open the recipe with Layers, Material or Supports beside the model.
2. Compare the material with the label on your spool, and the build plate with the one on the printer.
3. If the recipe asks for a plate temperature, type the one on the filament's label.
4. Slice again after every change.

The recipes that come with Alloy are for planning and are not approved for printing yet.

### Look through the layers

`start-inspect`

After slicing you see every line the printer would lay. A minute here can save hours at the printer.

1. Start with the first layer. It should be wide, whole and flat on the plate.
2. Move the slider up and look for lines that start in the air. They need support, or another side down.
3. Look at thin walls and small text. What is thinner than one line is left out.
4. Open Print plan, under More, for the time, the filament and what the file leaves out.

A good picture does not promise a good print. The printer, the filament and the plate have their say too.

### Choose a material

`start-material`

PLA is the easiest to start with. PETG is tougher and strings more. TPU bends and has to be fed straight from the holder. PVA is for supports that dissolve in water, and it has to be dry.

1. Open Learn, then Materials, to see what your printer takes and what it does not.
2. Read the spool's label: the material, 1.75 mm, and its temperatures.
3. Choose the same material in the recipe.
4. Do not print from a spool that is tangled, or that you know nothing about.

What Bambu Lab says a printer takes is about the printer. It does not mean that Alloy may send a print to it.

### Know when to stop

`start-stop`  
**Stop first.**

Some things are never a matter of settings: smoke, a burnt smell, grinding, a part knocking against the nozzle, a damaged cable, or molten plastic where it should not be.

1. Stop the print at the printer, or switch it off at the wall, if you can do that safely.
2. Keep your hands away from hot and moving parts.
3. If something burns, leave the room, close the door and call the fire service.
4. If nothing burns, stay with the printer until it has cooled down.
5. Ask the printer maker's support before you use it again.

Alloy has no instructions for repairing electrics or hot parts, on purpose.

## The basics

### The first layer

`first-layer`

Everything stands on the first layer. Good lines are slightly flat, touch each other and stay where they are laid. Round lines that lie apart were laid too high; lines that are almost see-through, with ridges between them, too low. Then the lowest edge of the part often bulges out.

1. Wash the plate with warm water and dish soap when it is cold, dry it, and do not touch it with your fingers afterwards.
2. Check that the plate in the recipe is the one on the printer.
3. Watch the first layer from beginning to end, without reaching in.
4. If it was laid too high or too low, run the printer's own levelling. Bambu printers then set the height, the Z offset, themselves.
5. Stop if lines come loose, gather at the nozzle, or the nozzle scrapes.

Do not touch the nozzle or the plate while they are hot or moving.

### Material, spool and feeding

`materials-basics`

The right material can still fail on the wrong way in. Soft TPU jams in an AMS lite, damp filament bubbles, and some spools do not fit or turn.

1. Look up your material under Materials, for your printer.
2. Use 1.75 mm filament. On an A1 mini, start with the spool on its holder.
3. Feed TPU from the holder, never through the AMS lite. PVA may go through it only while it is dry.
4. Keep filament dry: in its bag, or in a box with drying beads.

An unknown, damp, tangled or almost empty spool is not ready for a long print.

### Layers, walls and infill

`layers-and-toolpath`

A slicer cuts the model into thin layers and draws the way of the nozzle through each. Walls are the skin. Infill is the grid inside. The file with all these moves is called G-code.

1. Thinner layers, like 0.12 mm, look smoother and take longer. 0.2 mm is a good start.
2. More walls make a part stronger than more infill does.
3. Lay the part on a wide flat side. This version prints no brim to hold a narrow one.
4. Look at the first layer, then at bridges and thin places, before you save the file.

You can always save a file to look at, also while printing stays locked.

### Model and plate

`concept-model`

The model is the shape. The plate is the heated surface it is printed on, drawn below the model in its real size.

1. Read the model's size below the view.
2. Keep every part inside the edges of the plate.
3. Use Undo if a move or a turn goes wrong.

The plate has the size of the printer you chose. Another printer has another plate.

### Nozzle

`concept-nozzle`

The nozzle is the hot metal tip that lays down the plastic. Most printers come with a hole of 0.4 mm. A smaller one draws finer, a larger one prints faster.

1. Check the size of the nozzle in your printer. It is often engraved on it.
2. Choose a recipe for the same size.
3. Filament with fibres or glitter wears out a brass nozzle; it needs a hardened one.

Let the printer cool down before you go near the nozzle. It is over 200 °C while printing.

### Profile and recipe

`concept-profile`

A profile holds what fits one printer and one material: temperatures, speeds and cooling. The recipe is the profile with your own changes.

1. Choose the profile of your printer, in the menu under Printer profile.
2. Choose the material in the recipe. Your layers, infill, walls, supports and plate stay as they are.
3. Every plate has a recipe of its own, and a new plate starts with the one you were using.
4. You can bring in a profile from Bambu Studio or from Alloy with Import a profile.
5. Slice again after a change.

A profile is a good starting point. It does not mean that a print with it has been tested.

### Walls

`concept-walls`

Walls are the closed lines around every layer. They carry most of the load, and they are what you see.

1. Two walls are fine for things to look at.
2. Use three or four for hooks, brackets and anything that is pulled or screwed.
3. Change them in the recipe, slice again, and compare the time.

Strength also depends on the shape, the material and the way the part lies on the plate.

### Infill

`concept-infill`

Infill is the grid inside the part. It holds up the top and keeps the walls from bending in. More of it costs time and filament, and adds less strength than one more wall.

1. 15 % is enough for most things.
2. Use 25 to 40 % for parts that carry a load, together with more walls.
3. If a flat top shows dents, pillows or gaps, add infill or one more solid layer at the top.
4. Slice again and compare the filament under Print plan.

Times and weights are estimates.

### Which side goes down

`concept-orientation`

A print is weakest between its layers, like wood along the grain. The side that lies on the plate also decides how much support you need and which face looks best.

1. Put a wide flat side down.
2. Turn hooks and levers so that the force runs along the layers and does not pull them apart.
3. Try Best side down, under Prepare, and look at the result.
4. Slice both ways and compare the time and the supports.

Best side down looks at supports only. It does not know where your part is loaded.

### Brim

`concept-brim`

A brim is a thin flat collar around the first layer. It holds down narrow parts and corners that want to lift, and is peeled off afterwards.

1. This version of Alloy prints no brim. Lay the part on a wide flat side instead.
2. In a file from another slicer, look at the first layer to see whether it has one.
3. Let the plate cool down before you peel a brim off.

The edge of a brim is thin and can be sharp.

### Supports

`concept-supports`

The printer cannot lay plastic in the air. Supports are thin columns below places that hang over. You break them off afterwards, and they leave a rougher surface.

1. Turn the model first. The best support is the one you do not need.
2. Slopes steeper than about 45° usually print without support.
3. Switch supports on in the recipe, slice, and check in the layers that they stand where they should.
4. Let the print cool before you break them off, and mind your eyes.

Supports made by Alloy are not approved for printing yet. They are there to look at and to plan with.

### Time and filament

`concept-estimates`

The print plan tells how long a print takes and how much filament it needs. Both are worked out from the lines in the file, not measured.

1. Add about a tenth to the time for heating up and the first checks of the printer.
2. The printer uses a little more filament at the start and for cleaning. Keep some on the spool.
3. Weigh the spool if you want to know what is left on it.

An amount in the inventory is only as good as the last time you counted it.

## Questions

### It opened. Can I print it?

`faq-import-printable`

Not always. That a file opens only means that Alloy can read the shape. It can still have holes, be a hundred times too small, or be wider than your plate.

1. Read the size and the words about holes below the view.
2. Repair small holes under More, Parts.
3. Slice it and look through the layers.
4. Read the warnings before you save the file.

Files from this version are for looking and planning, whatever the model is.

### STL or 3MF?

`faq-stl-3mf`

An STL holds only the surface of one shape, without units or colours. A 3MF can hold several parts, their places and the settings of a slicer. Take the 3MF if you have the choice.

1. After opening a 3MF, read which settings Alloy took over and which it left out.
2. After opening an STL, check the size: the file does not say whether it is in millimetres or inches.
3. Keep the file of your drawing program too.

Alloy names every setting of a 3MF that it cannot use.

### What does slicing do?

`faq-slicing`

It cuts the model into layers and draws the way of the nozzle through each one, with your recipe. The printer follows these lines, one after the other.

1. Tap Slice. Alloy does it on this phone, and nothing is sent anywhere.
2. Move the slider to see each layer.
3. Look at supports, thin places and the warnings.
4. Change the recipe and slice again as often as you like.

The engine of this version is not approved for printing yet, so its files are for looking and planning.

### How good are the times and grams?

`faq-estimates`

Good enough to plan an evening, not to the minute. Heating, cleaning and levelling come on top, and every printer speeds up and slows down in its own way.

1. Add about a tenth to the time.
2. Have a little more filament on the spool than the plan says.
3. Note how long your printer really took, and you will soon know the difference.

An estimate is no reason to leave a printer alone.

### When do I need supports?

`faq-supports`

When something would be printed in the air: an arm that sticks out, a ceiling wider than about 10 mm, or a slope flatter than 45°.

1. Slice without supports first and look for lines that start in the air.
2. Turn the model, and see whether they go away.
3. If not, switch supports on in the recipe and slice again.
4. Compare time and filament with and without.

Supports leave marks. Turn the face that matters most up or to the side. Supports made by Alloy are not approved for printing yet.

### A1 mini, A1 or P1S?

`faq-printer-profile`

Choose the one that stands in front of you. Its name is on the printer. They differ in the size of the plate, in speed, and in what they can heat.

1. Open the menu, then Printer profile, then Printer.
2. Your material, layers and supports stay, as far as the other printer has a recipe for them.
3. Look at the plate again: what fits on an A1 may be too large for an A1 mini.

Never choose a larger printer only to make a model fit.

### Which spool can I use?

`faq-spools`

1.75 mm filament of a material that your printer takes. Under Materials you see for each one how well it prints and how it has to be fed.

1. Open Learn, then Materials, and find your printer.
2. Read whether the material goes through your feeder, or only from the holder.
3. Check that the spool fits and turns. Cardboard spools can slip or shed dust.
4. Dry it if the page says so.

Do not force a spool into a feeder that it is not listed for.

### Can Alloy send to my printer?

`faq-send-share`  
**Stop first.**

Not yet. Sending is locked until the slicing engine, the recipe and the printer have been tested together. That also goes for handing a file to Bambu Handy.

1. Use Save to look at to keep a sliced file.
2. To print today, tap More, then Save the model, and open that file in the program of your printer's maker.
3. Printer check, under More, lists what is still missing.

Do not look for a way around the lock. A file that was never tested can damage a printer.

### What if the printer does something strange?

`faq-unsafe`  
**Stop first.**

Stop it first, and find out why later. Smoke, a strange smell, knocking, a damaged cable or leaking plastic are never solved by other settings.

1. Stop the print at the printer, or switch it off at the wall, if you can do that safely.
2. Keep away from hot and moving parts.
3. If something burns, leave the room, close the door and call the fire service.
4. If nothing burns, stay with it until it is cold.
5. Ask the maker's support before the next print.

These pages do not replace somebody who looks at the printer, and they are no repair guide.

## Something went wrong

### The print does not stick to the plate

`symptom-not-sticking`

The first lines come off, curl up or are dragged along. Most often the plate is greasy, or the recipe is for another plate. Sometimes the plate is too cold for the material, or the part stands on a very small foot.

1. If the nozzle hits the print, or the part is loose, stop the print first, when you can reach the controls safely.
2. Let the plate cool. Wash it with warm water and dish soap, dry it, and hold it by its edges.
3. Check that the build plate in the recipe is the one on the printer, and its temperature the one on the filament's label.
4. Run the printer's own levelling before the next print.
5. Lay the part on a wider side, or use several small parts that stand well.

If it still does not hold on a clean plate, ask the printer maker's support. Do not touch the nozzle or the plate while they are hot or moving.

### The print does not come off the plate

`symptom-stuck-to-plate`

The print is finished and holds on to the plate. Most often the plate is still warm. PETG and TPU can hold too well on a smooth plate.

1. Wait until the plate is at room temperature. Many prints let go by themselves then.
2. Take the plate off the printer, hold it by its edges and bend it a little, one way and then the other.
3. If an edge stays down, push a plastic scraper under it, away from your hands. A knife slips and scratches the plate.
4. Before the next print on a smooth plate, put on a thin layer of glue stick: with PETG and TPU it keeps the two apart.

This is for a plate that you can take off the printer and bend. Ask the printer's maker about any other.

### Supports do not come off

`symptom-supports-stuck`

The supports hold on to the print, or leave lumps and scars where they stood. They stand too close, the nozzle was too hot, or there are more of them than the part needs.

1. Let the print cool down. Cold supports snap, and warm ones bend.
2. Put on glasses: the bits fly. Start at an edge and pull small pieces off with flat pliers, away from your face.
3. Cut what is left with side cutters, and sand the place lightly.
4. For the next print, turn the model so that less of it hangs over, and the face that matters looks up or to the side.
5. Lower the nozzle temperature by 5 °C, inside the range on the label.

Supports made by Alloy are not approved for printing yet. PVA is a support material that dissolves in water.

### Too much plastic

`symptom-over-extrusion`

Lines bulge, the top is rough with ridges, the nozzle scrapes over the print, and parts come out a little too large or do not fit into each other. More plastic comes out than there is room for.

1. Check that the nozzle size and the material in the recipe are the real ones.
2. Run the printer's own flow calibration for this spool.
3. Lower the nozzle temperature by 5 °C and print a small test.
4. For parts that go into each other, leave 0.2 to 0.3 mm of room in the design.

If the nozzle hits the print hard or pushes it, stop. A hole always comes out a little smaller than it was drawn.

### Strings, hairs or blobs

`symptom-stringing`

Fine threads hang between the parts of the print, or small blobs sit on the surface. Plastic leaks from the nozzle while it moves. Damp filament is the most common reason; a nozzle that is too hot is the next. PETG and TPU always string a little.

1. Dry the filament the way its maker says, and try again. Crackling or steam at the nozzle means it is damp.
2. Check that the material in the recipe is the one on the spool.
3. Lower the nozzle temperature by 5 °C and print a small test. Stay inside the range on the label.
4. Keep parts close together, so that the nozzle travels less.
5. Take off thin hairs by hand, or with a short breath of warm air.

If blobs come from around the nozzle itself, and not from the tip, stop and read the page about a leak.

### Smoke, grinding or a burnt smell

`universal-hard-stop`  
**Stop first.**

Smoke, a burnt smell, grinding, parts hitting each other, a loose wire, a damaged cable, a leak at the hotend or a loose print near moving parts: stop first and look for the cause later.

1. Stop the print at the printer, or switch it off at the wall, only if you can reach it safely. If something burns, leave the room, close the door and call the fire service.
2. Do not go on reading or trying things while anything is hot, moving or under power in a way it should not be.
3. If nothing burns, stay with the printer until it is cold.
4. Write down what the screen says and take a picture, then ask the maker's support or a repair service.

Do not take hot parts apart, open anything that carries mains power, push the axes by force, bypass a safety switch or update the firmware because of this.

### The printer does not answer

`connection-not-confirmed`  
**Stop first.**

Alloy asked the printer something and got no answer, or an old one. So it does not know whether the printer is printing. The printer may be off, asleep, or on another Wi-Fi.

1. Look at the printer's own screen. What it says is right, whatever the app shows.
2. Check that the printer is on, and on the same Wi-Fi as this phone.
3. Open Printer in the menu and read the last job before you do anything else.
4. Connect again in the usual way, with Connect a printer. Do not send the file a second time until you know what the first one did.

Alloy keeps checking the printer's certificate, also now. Do not try to get around that: it makes sure that Alloy talks to your printer and to nothing else.

### Corners lift or the part bends

`symptom-warping`

The edges of the print come up from the plate, or the whole part bends like a shell. Plastic shrinks as it cools and pulls its corners up. Large flat parts, sharp corners and draughts make it worse.

*Picture:* Bottom right shows a curling edge. An example, not your printer.

1. If the part gets loose or the nozzle hits it, stop the print.
2. Wash the plate when it is cold, and check that the plate in the recipe is the right one.
3. Keep the printer away from open windows, fans and air conditioning.
4. Turn the part so that a smaller side lies down, or round its corners in the design.
5. Let the plate cool before you take the part off.

Keep the temperatures inside the range on the filament's label, and do not put a cover over a printer that was not made for one.

### Gaps, or thin and weak lines

`symptom-under-extrusion`  
**Stop first.**

Lines are missing, thin or do not touch each other, and the part breaks easily. Too little plastic arrives, or none: the spool is caught, the filament slips, or the nozzle is partly clogged. A feeder that clicks is a sign of it.

1. If something grinds or knocks, stop the print.
2. See whether the spool turns freely and the filament does not cross itself.
3. Check that the material and the nozzle temperature in the recipe match the label. Too cold means too little plastic.
4. Load the filament again with the printer's own menu, and watch whether it comes out evenly.
5. If it does not, follow the printer maker's guide for a clogged nozzle.

Do not pull filament out of a feeder that is running, and do not open a hot nozzle.

### Layers are shifted sideways

`symptom-layer-shift`  
**Stop first.**

From one height on, everything stands a little to the side, like a pushed stack of paper. The nozzle hit something, or the plate or the head was held up for a moment.

1. If the printer is still printing, stop it.
2. When it is cold and off, look for things in the way: a curled edge, a cable, a clip, or a plate that does not sit right.
3. See that the printer stands firmly and nothing leans against it.
4. Print again. If the shift comes back at another height, ask the maker's support.

Never push the axes by force, and do not let a print go on after a knock that you cannot explain.

### A tangle of plastic instead of a print

`symptom-spaghetti`  
**Stop first.**

The print came loose and the printer went on laying lines into the air. The tangle can wrap itself around the nozzle.

1. Stop the print, if you can reach the controls safely.
2. Keep your hands out while anything is hot or moves.
3. Wait until the printer is cold, then take the tangle off. If plastic has grown around the nozzle, leave it and ask the maker's support.
4. Look at the first layer of the same file: a small foot is the usual reason. Lay the part on a wider side, and wash the plate.

Somebody has to be there for this. Alloy cannot see what hangs at the nozzle.

### The filament does not move

`symptom-feed-route`

The spool does not turn, or the filament does not come through. It is often crossed over itself on the spool, or the spool rubs. Soft TPU gets stuck in an AMS lite.

1. Pause the print at the printer.
2. When it is cool and standing still, see whether the spool turns and the filament runs free.
3. Unwind a crossed turn by hand, and always keep hold of the loose end.
4. Feed TPU from the holder. Look under Materials for what your feeder takes.
5. Cut a bent or chewed end off straight before you load it again.

If the feeder keeps failing, follow its maker's guide. Do not open it while it has power.

### A temperature warning, or strange heat

`symptom-temperature`  
**Stop first.**

The printer reports a temperature error, or something is hot that should not be. A number on the screen does not mean that a part is safe to touch.

1. Stop the print and switch the printer off at the wall, if you can do that safely.
2. If something burns, leave the room, close the door and call the fire service.
3. If nothing burns, stay nearby until it is cold.
4. Do not open the hotend or anything electrical.
5. Look up the error on the maker's support pages, and do not print again before it is explained.

A burnt smell, smoke, a damaged wire or a leak is a case for the maker's support or a repair service.

### A loose wire or a damaged cable

`hard-stop-damaged-cable`  
**Stop first.**

A wire that is loose, pinched or has lost its skin can cause a fire. No setting helps here.

1. Switch the printer off at the wall, if you can do that safely.
2. If something burns, leave the room, close the door and call the fire service.
3. Do not use it again, not even for a short print.
4. Do not tape it up or bypass a switch.
5. Ask the maker's support or a repair service.

Alloy gives no instructions for repairing electrical parts.

### Plastic leaks around the nozzle

`hard-stop-leaking-hotend`  
**Stop first.**

Molten plastic comes out beside the nozzle, or grows into a lump around it. It can ruin the hot end of the printer and burn you.

1. Stop the print, if you can do that safely.
2. Keep away from hot and moving parts.
3. Let everything cool down. Do not pull at the lump, scrape it or cut it off.
4. Follow the maker's guide for cleaning, or ask its support.

Taking a hot end apart is work for the maker's guide, not for this page.

### A print or a transfer was interrupted

`hard-stop-recovery`  
**Stop first.**

The phone or the printer lost the connection while a file was on its way, or while it was printing. Nobody knows yet how it ended, so Alloy does not try again by itself.

1. Look at the printer: is it printing, waiting, or finished?
2. Open Printer in the menu and read what Alloy knows about the last job.
3. Connect again in the usual way.
4. Start something new only when the plate is empty and the last job is settled.

Sending stays locked until you have looked at the last job.

### You do not know the material, or it does not fit

`hard-stop-unknown-material`  
**Stop first.**

Without the name of the material nobody knows its temperature. Too hot can give off harmful fumes, too cold can clog the nozzle. ABS, ASA, PC and filament with fibres are not for an A1 mini.

1. Do not print with it.
2. Look for the name on the spool, the box or the order.
3. Look it up under Materials, for your printer.
4. Choose a material that is listed there. You can still slice and look at the layers meanwhile.

Alloy does not send a print with a material that the printer is not made for.

### Gaps in the first layer

`symptom-first-layer-gaps`

The first lines lie beside each other like spaghetti on a plate, with gaps between them, or patches stay empty. The nozzle was too far from the plate, or the plate is greasy or bent there.

*Picture:* Top right shows separated lines, top left even ones. An example, not your printer.

1. Watch from a distance, and stop if the part drags or the nozzle hits it.
2. When it is cold, wash the plate, and see that nothing lies under it and that it sits flat.
3. Run the printer's own levelling.
4. Check the plate, the nozzle size and the material in the recipe against the real ones.

Do not reach in or turn screws while the printer is running.

### Plastic gathers at the nozzle

`symptom-first-layer-bunched`  
**Stop first.**

The first line does not stay on the plate. It sticks to the nozzle and follows it around as a growing lump.

*Picture:* Bottom left shows material gathering at the nozzle. An example, not your printer.

1. Stop the print, if you can reach the controls safely.
2. Keep your hands away: a hot nozzle and moving axes are right there.
3. Let the printer cool down. Then wash the plate and look at the nozzle for old plastic.
4. Check the plate and its temperature in the recipe before you try again.

Do not pull plastic off a hot nozzle. If it has grown around it, follow the maker's guide.

### Bridges sag

`symptom-bridge-droop`

Lines that span a gap hang down in the middle. The gap is too wide, the plastic is too hot, or it is not cooled enough.

1. Look at the bridge in the layers. It should run the short way across the gap.
2. Turn the part so that the gap gets shorter or disappears.
3. Put a support below, or a small slope instead of a flat ceiling.
4. Check that the material in the recipe is right: its fan speed comes from there.

What looks fine in the layers can still sag a little. Up to about 10 mm is easy for most printers.

### A line or a row of dots on the side

`symptom-surface-seam`

Every layer starts and ends somewhere. Where these places lie above each other, you see a fine line down the side, the seam. It is normal and harmless.

1. Look in the layers where each one begins.
2. Turn the part so that the seam falls on a back side or along an edge.
3. A round part always shows it somewhere. Sand it lightly if it bothers you.
4. Blobs all over the surface are something else: look under strings and blobs.

Do not change settings of the printer while it is printing.

### Grinding, rattling or other noise

`symptom-noisy-motion`  
**Stop first.**

It sounds rough, blocked or simply different from usual. A hum and a soft whistle are normal; knocking and grinding are not.

1. Stop the print if it grinds or knocks, and you can do that safely.
2. Do not hold, push or turn anything by hand while it has power.
3. When it is off and cold, look for something in the way: a piece of plastic, a cable, a plate that is not flat.
4. See that the printer stands on a firm table.
5. If the noise comes back, write down when it happens and ask the maker's support.

Never push the axes, the belts or the head by force.

### The model does not fit the plate

`symptom-out-of-bounds`

A part hangs over the edge, or is too high. Alloy does not slice it like that.

1. Check that the printer in Alloy is the one you have.
2. Turn the model by 45°: a long part sometimes fits across the plate.
3. Make it smaller under Prepare, or print it in pieces.
4. On a P1S, leave the front left corner of the plate free too: the printer cannot print there.
5. Slice again.

Do not choose a larger printer only to make the message go away. The real one would run into its frame.

### The spool is empty, or nearly

`symptom-runout`

The printer stops and says that the filament has run out, or you are not sure that the rest is enough.

1. Compare the grams under Print plan with what is left. Weigh the spool and take off the empty spool's weight.
2. If the printer waits for filament, load the same material, best from the same maker, with the printer's own menu.
3. Check on the printer's screen that it goes on where it stopped.
4. Count the new spool in the inventory.

Another material or brand can need another temperature. Do not change it in the middle of a print.

### The filament is damp

`symptom-moisture`

It crackles or steams at the nozzle, strings a lot, and the surface gets rough and full of bubbles. Old, damp PLA gets brittle and snaps. Plastic takes water from the air. TPU, PVA and PETG do so fastest.

1. Dry the spool in a filament dryer, at the temperature and for the time its maker gives.
2. Bambu Lab asks for 8 hours at 70 °C for TPU 95A HF.
3. Keep it in a closed box or bag with drying beads afterwards.
4. Print PVA straight after drying.

Do not dry filament on the printer's nozzle or over a flame, and do not use an oven that you cook in. Too hot, and the spool melts together.

### The plate is dirty or looks worn

`symptom-plate-residue`

You see fingerprints, glue, old plastic, or a shiny spot where nothing holds any more.

1. Wait until the plate is cold and the printer stands still, then take the plate off.
2. Wash it with warm water, dish soap and a soft sponge, rinse it, and let it dry.
3. Hold it by its edges from now on.
4. If one spot never holds, print beside it, or turn the plate if it has two sides.

Use only what the plate's maker allows. Acetone and steel scrapers ruin many coatings.

### Another app does not take the file

`symptom-export-rejected`  
**Stop first.**

You saved a sliced file, and the printer's app or another program refuses it. Files of this version are made to be looked at, and their name says that they are not for printing.

1. Do not rename or change the file to make it fit.
2. To print, tap More, then Save the model. That writes the model as it stands on the plate, and the program of your printer's maker can slice it.
3. To keep working on another phone, save the project from the menu and open it there.
4. If a file that is only meant to be looked at does not open, save it once more: it may not have been whole.

That an app opens a file does not mean that the printer may print it.

### The printer says it is busy

`symptom-printer-busy`  
**Stop first.**

The printer has a job, is heating or cleaning, or has not said anything new for a while. Alloy does not start a second job on top of it.

1. Look at the printer's own screen.
2. Wait until it has finished, and take the last print off the plate.
3. Open Printer in the menu to see what it says now.
4. Do not tap start again and again. One of them may get through late.

Alloy only goes on once the printer itself has said that it is free.

### Layers come apart

`symptom-layers-split`

Cracks run along the layers, or the print snaps there. Each layer has to melt into the one below it, and something kept it too cold: a cool nozzle, much wind from the fan, a draught, or lines that are laid too fast or too high.

1. Raise the nozzle temperature by 5 °C, inside the range on the label.
2. Turn the fan down a little for PETG, and keep the printer out of a draught.
3. Use thinner layers: at most three quarters of the width of the nozzle.
4. Dry the filament the way its maker says. Damp filament makes weak layers too.
5. Still gaps between the lines? Read the page about thin and weak lines.

A print always breaks most easily between its layers. For a part that has to hold something, turn the model so that the pull runs along the layers.

### Waves beside edges

`symptom-ringing`

Faint waves or ghosts of an edge repeat on the wall beside a corner, a hole or a letter. The head shakes a little after a sharp turn. It is a matter of looks and does not make the part weaker.

1. Lower the speed of the outer wall, for example from 200 to 100 mm/s.
2. Stand the printer on a heavy table that does not rock, and take away what shakes beside it.
3. Run the printer's own calibration, which measures how it shakes.
4. With the printer off, feel whether a belt or a screw is loose. The maker's guide says how tight they have to be.

Waves over the whole wall that are the same on each side come from something else, such as a loose belt.

### Alloy was closed in the middle of something

`symptom-app-interrupted`  
**Stop first.**

The phone closed the app, or ran out of battery, while it was slicing or following a print.

1. Open Alloy again. Your plates are still there.
2. A slice that was not finished has to be started again. Close other apps first if the model is large.
3. If a print was running, look at the printer before you touch anything in the app.
4. Read the last job under Printer in the menu, and close it when you know how it ended.

Alloy never starts or repeats a print by itself after it was closed.

<!-- end of the articles -->

## A1 mini material and feed-route messages

These messages apply only after the active printer is confirmed as **Bambu Lab
A1 mini**. Material availability must come from a versioned compatibility
record, not from a hard-coded chip. Initial published reference: Bambu Lab A1
mini product specification and material guidance, reviewed 2026-09-28. Verify
against the current official source before changing a recipe.

### Picker labels

| State | Label and message | Available action |
| --- | --- | --- |
| Qualified | `Qualified in Alloy` — `Tested for A1 mini / <nozzle> / <plate> / <recipe revision>.` | Show only when matching qualification evidence exists. |
| Manufacturer-supported, not Alloy-qualified | `Supported by Bambu Lab; not yet validated by Alloy for direct print.` | Slice/inspect/export only, subject to other gates. |
| Not recommended | `Not recommended for A1 mini. Alloy will not prepare a direct job with this material.` | Explain why and offer a supported alternative. |
| Unknown or custom | `No validated Alloy recipe for this spool.` | Save as draft or export only. |

### Material-family cards

| Family | A1 mini card copy | Feed-route rule |
| --- | --- | --- |
| PLA variants | `A good first material when the active recipe matches this spool.` | Start with the external-spool/direct path until the exact route is qualified. |
| PETG | `Bambu Lab lists PETG as ideal for A1 mini. It is not Alloy-qualified until this exact recipe has evidence.` | Show the selected route and recipe state; do not infer approval from the name. |
| TPU | `Flexible filament needs a route that is marked compatible for this exact TPU recipe.` | Do not present AMS lite as compatible unless the active material record says it is. For TPU 85A/90A, show `External/direct feed required` when supported by the current Bambu guidance. |
| PVA | `Bambu Lab lists PVA as ideal for A1 mini. Alloy needs a verified recipe before direct print.` | Route and multi-material use remain scoped to the selected, qualified profile. |
| ABS, ASA, PC, PA, PET, CF/GF families | `Not recommended for A1 mini in this release.` | Block direct job preparation. Do not suggest an enclosure or a workaround. |

### Feed-route cards

**External spool / direct feed — `Available when qualified`**

`Confirm 1.75 mm filament, a clear visible path, the selected spool, and the
correct recipe. Do not pull filament through a powered feeder or open the
hotend to clear a problem.`

**AMS lite — `Separate qualification required`**

`A feed route is not approved just because the printer is an A1 mini Combo.
Check the exact spool and material record. If the route is not qualified, use
inspection/export only.`

**Regular AMS — `Not available for A1 mini`**

`The regular AMS is not an A1 mini route. Choose an external-spool or a
separately qualified AMS lite setup.`

**Tangled, wet, or near-empty spool — `Review before print`**

`Alloy cannot prove spool condition from its name. Confirm the feed path and
material condition using the filament and printer maker's current guidance.`

### Estimate labels

`Model material` · `Support material` · `Purge / transition material` · `Prime
and cleaning material` · `Safety reserve`

If Alloy cannot calculate one component, display **Not available** for that
component and do not show a deceptively exact total. `Remaining on spool` is
always an estimate unless supplied by fresh printer telemetry or a user-recorded
scale measurement.

## Visual and motion handoff

Use visual assets to explain a physical idea, never to assert a safety fact.

- **Exact geometry:** runtime Alloy GLES or licensed source geometry. This
  includes plate bounds, printer orientation, nozzle clearance, and feed route.
- **Abstract intuition:** original generated 3D stills. One subject, smooth
  light/dark field, and a soft local bloom/grid under the object. No global
  grain, hard-edged bloom, Bambu marks, UI copies, pseudo-text, or unsafe
  operation.
- **Symptoms:** reviewed original/licensed photos with matching normal/failure
  framing. Label them `Example symptom — not a remote diagnosis`.
- **Motion:** one short animation per screen. Respect Reduce Motion, include a
  static equivalent and descriptive alt text, and never use colour or glow as
  the sole warning signal.
- **Loading:** use `anim-filament-sweep`. The hotend travels left to right near
  the bottom safe area; its nozzle tip meets the top edge of the bar at the
  progress boundary. The single rounded filament line fills once. Centre copy
  may read `Reading the model`, `Checking the build plate`, `Planning each
  layer`, `Tracing the toolpath`, or `Getting your print ready` only when it
  matches a real job stage; otherwise use `Working on your model`.

## Release editorial checks

- Every card works offline after install and at 200% text scale.
- Screen readers announce severity before actions; every visual has useful alt
  text and a reduced-motion equivalent.
- All printer/material claims resolve to a dated source record and a visible
  scope label.
- Search accepts both beginner and expert wording, such as `print came loose`
  and `adhesion failure`.
- A `Stop` or `Gate` card cannot be visually confused with a successful state.
- A user can reach the exact missing print gate from `Why is this locked?`.
- No learning acknowledgement enables direct printing, changes a recipe, or
  bypasses a hardware, profile, certificate, support, or recovery gate.
