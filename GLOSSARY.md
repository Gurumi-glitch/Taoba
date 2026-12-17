# Taoyuan bus

A personal app that tells a rider in Taoyuan when their bus will reach their
stop, and whether that claim is backed by a real bus on the road.

## Network

**Route** (路線):
A numbered bus service, such as 1 or 102, with one or two **Directions**.
_Avoid_: line, bus number

**Direction** (方向):
One way along a **Route**, named by its destination, with an ordered list of
**Stops**.
_Avoid_: 去程/返程 when the destination name is available

**Out-and-back route** (折返線):
A **Route** the site sends as one list of **Stops** that turns back partway,
such as 102. The app shows its two halves as two **Directions**.
_Avoid_: circular route (a circular **Route** never turns back)

**Stop** (站牌):
A place where a **Route** picks up riders, at one position in a
**Direction**'s order.
_Avoid_: station (a station groups several **Stops**)

**Station** (站):
A group of **Stops** that share a name and stand close together, such as the
two **Stops** of 東山里 on opposite sides of the road. Nearby lists and
distances count **Stations**, not **Stops**.
_Avoid_: spot, stop group

**Pole** (站牌柱):
One physical sign post of a **Station**. Several **Stops** can share a
**Pole**, and a **Station** can have several **Poles**, such as the three at
復興中正路口(桃園火車站). Riders wait at a **Pole**.
_Avoid_: stand, sign

**Favorite** (最愛):
Something the rider saved to 最愛. It is one of two kinds:

- A **Station Favorite**: a **Route** at one **Station**. It covers the
  **Directions** the rider starred there, one star tap per **Direction**, such
  as 1 toward 桃園 at 東山里. Its rows show **ETAs**.
- A **Route Favorite**: a whole **Route**, both **Directions**, with no
  **Station**, saved with the star in the route view's head, such as 2003. Its
  row shows no **ETA**; it opens the route view.

_Avoid_: bookmark, saved stop

**Trip** (班次):
One scheduled run of a **Route** in one **Direction**, identified by its
departure time from the first **Stop**.
_Avoid_: run, service

**Trip change** (班次異動):
A cancellation, an added **Trip**, or a changed departure time, with the
reason the operator gives.
_Avoid_: alert, notice

## Real time

**Vehicle** (車輛):
A bus on the road, identified by its plate, that reports its position.
_Avoid_: car

**Accessible vehicle** (無障礙車):
A **Vehicle** the site says has a low floor or a lift, so a rider with a
wheelchair or a pram can board. When the site says nothing about a **Vehicle**,
it is not called accessible.
_Avoid_: accessible route (the site's mark on a **Route**, which the app does
not show), low-floor bus

**Vehicle position** (車輛位置):
Where a **Vehicle** last reported itself, with the time of that report.

**Data age** (資料年齡):
How old a displayed value is, counted from when the source produced it.

**ETA** (到站預估):
The site's estimate of when the next **Vehicle** reaches a **Stop**.
_Avoid_: arrival time (ambiguous with **Scheduled time**)

**Scheduled time** (班表時間):
When a **Trip** is due at a **Stop** according to the timetable, with no
**Vehicle** behind it.

**First-stop departure** (首站發車):
When a **Trip** leaves its first **Stop**. Before the **Trip** leaves, the
site sends it for some later **Stops** as 首站 HH:MM. The **Trip** reaches
such a **Stop** later than this time, so it is not that **Stop**'s
**Scheduled time**.

**Headway** (班距):
The gap between **Trips** that the site sends in place of a time, such as
每15分. No **Trip** is behind it.
_Avoid_: frequency

**Wait** (候車):
A rider's choice to watch one **Stop** in one **Direction**, kept until the
rider ends it or the app starts on a later Taipei date. One **Wait** at a
time. It follows the **Stop**, never a plate: each read shows that **Stop**'s
**Backing vehicle**, so a missed bus hands over to the next one.
_Avoid_: tracking, trip (a **Trip** is a scheduled run)

**Boarding stop** (上車站):
The **Stop** a **Wait** watches.
_Avoid_: my stop, origin

**Source label** (來源標示):
The mark on every displayed time that says whether it is live, an
**Unchecked ETA**, scheduled, a **First-stop departure**, a **Headway** or
unknown.

## Checks

**Backing vehicle** (對應車輛):
The **Vehicle** upstream of a **Stop** that an **ETA** is about. An **ETA**
with no **Backing vehicle** is not backed by a bus on the road.
_Avoid_: matching bus

**Unchecked ETA** (未核對):
An **ETA** the app has not yet compared with **Vehicle positions**, so it is
not known whether it has a **Backing vehicle**.
_Avoid_: unverified, estimate

**ETA slip** (ETA 延後):
An **ETA** for the same **Trip** moving later between two reads.

**Stalled vehicle** (停滯車輛):
A **Backing vehicle** whose fresh **Vehicle positions** show no progress for
several minutes.

**Evidence panel** (證據面板):
The expandable detail under an **ETA** that shows its **Backing vehicle**,
**Vehicle position**, **Data age** and **ETA slips**.

## Reports

**Report** (回報):
A short message a rider sends to the developer from the app, in the rider's
own words. It carries nothing the app reads from the phone itself.
_Avoid_: feedback, ticket, bug report

**Report kind** (回報類別):
Whether a **Report** is a problem (問題回報) or a suggestion (功能建議). The
rider picks one; a problem is the default.
_Avoid_: category, type
