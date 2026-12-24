//! A gallery of numbered prints whose rule of ownership holds the artist's part.
//!
//! The artist makes a work: a title, the number its picture is drawn from, a
//! price and up to 50 copies. A wallet buys the next copy, "3 of 20", and owns
//! that print. It may offer the print for sale here, or give it away. When a
//! print is sold again, one call moves the artist's part, the seller's rest
//! and the print itself: all of them or none.
//!
//! A print changes hands in three calls and no other: `buy_new`, `buy` and
//! `give`. Only `give` pays the artist nothing, because it moves no money. This
//! contract cannot see money that two people pay each other elsewhere for a
//! gift, or another contract that joins such a payment to a `give`: the rule
//! holds for the sales made here.
//!
//! These are the gallery's own small records, not OpenZeppelin's `non_fungible`:
//! that standard gives every token a `transfer` and an `approve`, which are the
//! very ways around this rule, and a resale here moves a print that its holder
//! does not sign for.
//!
//! The contract never holds money. Amounts are whole numbers of the test money's
//! smallest unit (10,000,000 of them make one test XLM).
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, Address, Env, String, Vec,
};

#[cfg(test)]
mod test;

/// The largest part of a resale the artist may ask for, in hundredths of the price.
pub const MOST_ARTIST_PERCENT: u32 = 25;
/// The highest price: 1,000,000 test XLM. The lowest is the smallest unit.
pub const HIGHEST_PRICE: i128 = 1_000_000 * 10_000_000;
/// The most copies of one work, and the most works in the gallery.
pub const MOST_COPIES: u32 = 50;
pub const MOST_WORKS: u32 = 40;
/// The longest gallery name and the longest title, in bytes.
pub const MOST_NAME_BYTES: u32 = 40;
pub const MOST_TITLE_BYTES: u32 = 60;
/// The most works or prints one reading answers.
pub const MOST_LISTED: u32 = 20;
/// A print's number is its work's number times this, and its copy's number: copy 3 of work 7 is print 703.
pub const NUMBER_STEP: u32 = 100;

/// One day of ledgers: one closes about every five seconds.
const DAY: u32 = 17_280;
/// The life the constructor gives the contract, which the publish pays once.
const PUBLISH_KEEP: u32 = 14 * DAY;
/// A call tops the contract up only when this much or less is left...
const CONTRACT_TOP_UP_BELOW: u32 = 6 * DAY;
/// ...and then to this, so no call pays for more than a week of its life.
const CONTRACT_KEEP: u32 = 7 * DAY;
/// The same for a record a call writes: at 29 days left or less, back to 30.
const RECORD_TOP_UP_BELOW: u32 = 29 * DAY;
const RECORD_KEEP: u32 = 30 * DAY;

/// Every refusal this contract makes, numbered from 900. The test money's own
/// refusals (1 to 15) also reach the caller: 10 is a wallet without enough test XLM.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The constructor's gallery name was empty or longer than `MOST_NAME_BYTES`.
    GalleryNameOutOfRange = 900,
    /// The constructor's percent was above `MOST_ARTIST_PERCENT`.
    PercentOutOfRange = 901,
    /// A title is 1 to `MOST_TITLE_BYTES` bytes.
    TitleOutOfRange = 902,
    /// A price is above zero and at most `HIGHEST_PRICE`.
    PriceOutOfRange = 903,
    /// A work has 1 to `MOST_COPIES` copies.
    CopiesOutOfRange = 904,
    /// The gallery has all its `MOST_WORKS` works.
    GalleryFull = 905,
    /// No work has this number.
    NoSuchWork = 906,
    /// Every copy of this work was sold.
    SoldOut = 907,
    /// No print has this number, or that copy was not sold yet.
    NoSuchPrint = 908,
    /// This wallet does not hold the print.
    NotYourPrint = 909,
    /// The print already belongs to this wallet. The unsold copies belong to the artist.
    AlreadyYours = 910,
    /// The holder does not offer this print.
    NotForSale = 911,
    /// The print has another price or another holder than the buyer named.
    OfferChanged = 912,
}

/// The gallery, as a page reads it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Overview {
    pub artist: Address,
    pub money_contract: Address,
    pub gallery_name: String,
    pub artist_percent: u32,
    /// How many works there are; the newest one's number.
    pub work_count: u32,
    /// What the artist's part of other people's sales has come to.
    pub artist_total: i128,
}

/// One work, as a page reads it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Work {
    /// The first work is 1.
    pub number: u32,
    pub title: String,
    /// The number the page draws the picture from. Two works may have the same one.
    pub design: u32,
    /// The price of a new copy, which never changes.
    pub price: i128,
    pub copies: u32,
    pub sold: u32,
}

/// One sold print, as a page reads it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Print {
    pub number: u32,
    pub work: u32,
    /// "3 of 20" is copy 3 of 20 copies.
    pub copy: u32,
    pub copies: u32,
    pub title: String,
    pub design: u32,
    pub holder: Address,
    /// What the holder asks for it, or 0 when it is not for sale.
    pub price: i128,
}

/// The values the contract was published with.
#[contracttype]
#[derive(Clone)]
struct Rules {
    artist: Address,
    money_contract: Address,
    gallery_name: String,
    artist_percent: u32,
}

/// One work and all its copies, in one record.
///
/// Both lists get their full length when the work is made: an unsold copy is the
/// artist's, with no price of its own. So a sale never makes the record longer and
/// never needs a new one. That matters because the network lets a change touch only
/// the records, and write only the bytes, that its trial run did: when many people
/// buy the same work at the same moment, each of them still gets a copy.
#[contracttype]
#[derive(Clone)]
struct WorkRecord {
    title: String,
    design: u32,
    price: i128,
    sold: u32,
    /// Who holds each copy, from copy 1.
    holders: Vec<Address>,
    /// What each holder asks for it: 0 when it is not for sale.
    prices: Vec<i128>,
}

// Each key carries the app's own word, so none is one of OpenZeppelin's.
#[contracttype]
#[derive(Clone)]
enum DataKey {
    PrintRules,
    /// How many works there are.
    PrintWorks,
    /// The artist's total from resales.
    PrintArtistTotal,
    /// A work and its copies, by the work's number.
    PrintWork(u32),
}

/// The artist hung a new work.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WorkMade {
    #[topic]
    pub work: u32,
    pub title: String,
    pub design: u32,
    pub price: i128,
    pub copies: u32,
}

/// A new print was sold: the whole price went to the artist.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SoldNew {
    #[topic]
    pub print: u32,
    pub buyer: Address,
    pub price: i128,
}

/// The holder offers the print, or changed its price.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Offered {
    #[topic]
    pub print: u32,
    pub holder: Address,
    pub price: i128,
}

/// The holder ended the offer.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TakenDown {
    #[topic]
    pub print: u32,
    pub holder: Address,
}

/// A print was sold again. `to_artist` and `to_seller` are what really moved.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SoldAgain {
    #[topic]
    pub print: u32,
    pub seller: Address,
    pub buyer: Address,
    pub price: i128,
    pub to_artist: i128,
    pub to_seller: i128,
}

/// A print was given away, which also ends its offer.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Given {
    #[topic]
    pub print: u32,
    pub from: Address,
    pub to: Address,
}

#[contract]
pub struct PrintGallery;

#[contractimpl]
impl PrintGallery {
    /// Runs once, when the contract is published: checks and stores its values, and keeps it alive two weeks.
    pub fn __constructor(
        e: &Env,
        artist: Address,
        money_contract: Address,
        gallery_name: String,
        artist_percent: u32,
    ) {
        if gallery_name.is_empty() || gallery_name.len() > MOST_NAME_BYTES {
            panic_with_error!(e, Error::GalleryNameOutOfRange);
        }
        if artist_percent > MOST_ARTIST_PERCENT {
            panic_with_error!(e, Error::PercentOutOfRange);
        }
        let rules = Rules {
            artist,
            money_contract,
            gallery_name,
            artist_percent,
        };
        let instance = e.storage().instance();
        instance.set(&DataKey::PrintRules, &rules);
        instance.set(&DataKey::PrintWorks, &0_u32);
        instance.set(&DataKey::PrintArtistTotal, &0_i128);
        instance.extend_ttl(PUBLISH_KEEP, PUBLISH_KEEP);
    }

    /// The artist only, signing this call: hangs a new work with `copies` copies at `price` each, and answers its number.
    pub fn make_work(
        e: &Env,
        title: String,
        design: u32,
        price: i128,
        copies: u32,
    ) -> Result<u32, Error> {
        let artist = rules(e).artist;
        artist.require_auth();
        if title.is_empty() || title.len() > MOST_TITLE_BYTES {
            return Err(Error::TitleOutOfRange);
        }
        check_price(price)?;
        if copies == 0 || copies > MOST_COPIES {
            return Err(Error::CopiesOutOfRange);
        }
        let work = work_count(e) + 1;
        if work > MOST_WORKS {
            return Err(Error::GalleryFull);
        }
        let mut record = WorkRecord {
            title: title.clone(),
            design,
            price,
            sold: 0,
            holders: Vec::new(e),
            prices: Vec::new(e),
        };
        for _ in 0..copies {
            record.holders.push_back(artist.clone());
            record.prices.push_back(0);
        }
        e.storage().instance().set(&DataKey::PrintWorks, &work);
        keep_work(e, work, &record);
        WorkMade {
            work,
            title,
            design,
            price,
            copies,
        }
        .publish(e);
        keep_contract_alive(e);
        Ok(work)
    }

    /// The buyer only, signing this call: pays the work's price to the artist, gets its next copy and learns that print's number.
    pub fn buy_new(e: &Env, buyer: Address, work: u32) -> Result<u32, Error> {
        buyer.require_auth();
        let mut record = work_of(e, work).ok_or(Error::NoSuchWork)?;
        let Rules {
            artist,
            money_contract,
            ..
        } = rules(e);
        if buyer == artist {
            return Err(Error::AlreadyYours);
        }
        if record.sold == record.holders.len() {
            return Err(Error::SoldOut);
        }
        record.holders.set(record.sold, buyer.clone());
        record.sold += 1;
        keep_work(e, work, &record);

        // The record is written; now the money.
        let price = record.price;
        TokenClient::new(e, &money_contract).transfer(&buyer, &artist, &price);
        let print = work * NUMBER_STEP + record.sold;
        SoldNew {
            print,
            buyer,
            price,
        }
        .publish(e);
        keep_contract_alive(e);
        Ok(print)
    }

    /// The holder only, signing this call: offers the print at `price`, or changes the price of its offer.
    pub fn offer(e: &Env, holder: Address, print: u32, price: i128) -> Result<(), Error> {
        holder.require_auth();
        let mut found = held_by(e, &holder, print)?;
        check_price(price)?;
        found.record.prices.set(found.place, price);
        keep_work(e, found.work, &found.record);
        Offered {
            print,
            holder,
            price,
        }
        .publish(e);
        keep_contract_alive(e);
        Ok(())
    }

    /// The holder only, signing this call: ends the offer of the print.
    pub fn take_down(e: &Env, holder: Address, print: u32) -> Result<(), Error> {
        holder.require_auth();
        let mut found = held_by(e, &holder, print)?;
        if found.price() == 0 {
            return Err(Error::NotForSale);
        }
        found.record.prices.set(found.place, 0);
        keep_work(e, found.work, &found.record);
        TakenDown { print, holder }.publish(e);
        keep_contract_alive(e);
        Ok(())
    }

    /// The buyer only, signing this call: buys an offered print. The artist gets the part, the seller the rest and the buyer the print, in one step.
    ///
    /// The buyer names the seller and the price that the page showed, and any
    /// other offer is refused: what a wallet signs says exactly who is paid what.
    pub fn buy(
        e: &Env,
        buyer: Address,
        print: u32,
        seller: Address,
        price: i128,
    ) -> Result<(), Error> {
        buyer.require_auth();
        let found = find(e, print)?;
        if found.holder() == buyer {
            return Err(Error::AlreadyYours);
        }
        if found.price() == 0 {
            return Err(Error::NotForSale);
        }
        if found.holder() != seller || found.price() != price {
            return Err(Error::OfferChanged);
        }
        let rules = rules(e);
        let (to_artist, to_seller) = shares(&rules, &buyer, &seller, price);
        hand_over(e, found, &buyer);
        if to_artist > 0 {
            let total = artist_total(e) + to_artist;
            e.storage()
                .instance()
                .set(&DataKey::PrintArtistTotal, &total);
        }

        // The records are written; now the money.
        let money = TokenClient::new(e, &rules.money_contract);
        if to_artist > 0 {
            money.transfer(&buyer, &rules.artist, &to_artist);
        }
        money.transfer(&buyer, &seller, &to_seller);
        SoldAgain {
            print,
            seller,
            buyer,
            price,
            to_artist,
            to_seller,
        }
        .publish(e);
        keep_contract_alive(e);
        Ok(())
    }

    /// The holder only, signing this call: gives the print to `to`. No money moves, and an offer of it ends.
    pub fn give(e: &Env, holder: Address, to: Address, print: u32) -> Result<(), Error> {
        holder.require_auth();
        let found = held_by(e, &holder, print)?;
        if to == holder {
            return Err(Error::AlreadyYours);
        }
        hand_over(e, found, &to);
        Given {
            print,
            from: holder,
            to,
        }
        .publish(e);
        keep_contract_alive(e);
        Ok(())
    }

    /// Anyone: the gallery's rules, how many works it has, and the artist's total from resales.
    pub fn overview(e: &Env) -> Overview {
        let Rules {
            artist,
            money_contract,
            gallery_name,
            artist_percent,
        } = rules(e);
        Overview {
            artist,
            money_contract,
            gallery_name,
            artist_percent,
            work_count: work_count(e),
            artist_total: artist_total(e),
        }
    }

    /// Anyone: the works numbered below `before`, newest first; 0 starts from the newest. At most `most`, and never more than `MOST_LISTED`.
    pub fn works(e: &Env, before: u32, most: u32) -> Vec<Work> {
        let newest = work_count(e).min(below(before) - 1);
        let mut listed = Vec::new(e);
        for number in (1..=newest).rev().take(most.min(MOST_LISTED) as usize) {
            let record = work_of(e, number).unwrap();
            listed.push_back(Work {
                number,
                title: record.title,
                design: record.design,
                price: record.price,
                copies: record.holders.len(),
                sold: record.sold,
            });
        }
        listed
    }

    /// Anyone: one sold print, or nothing when no sold print has this number.
    pub fn print(e: &Env, number: u32) -> Option<Print> {
        let found = find(e, number).ok()?;
        Some(print_at(&found.record, found.work, found.place))
    }

    /// Anyone: the prints `wallet` holds, numbered below `before`, from the highest number; 0 starts from the highest. At most `most`, and never more than `MOST_LISTED`.
    pub fn prints_of(e: &Env, wallet: Address, before: u32, most: u32) -> Vec<Print> {
        list(e, before, most, |record, place| {
            record.holders.get_unchecked(place) == wallet
        })
    }

    /// Anyone: the prints for sale again, in the same order and pages.
    pub fn offers(e: &Env, before: u32, most: u32) -> Vec<Print> {
        list(e, before, most, |record, place| {
            record.prices.get_unchecked(place) > 0
        })
    }
}

fn rules(e: &Env) -> Rules {
    e.storage().instance().get(&DataKey::PrintRules).unwrap()
}

fn work_count(e: &Env) -> u32 {
    e.storage().instance().get(&DataKey::PrintWorks).unwrap()
}

fn artist_total(e: &Env) -> i128 {
    e.storage()
        .instance()
        .get(&DataKey::PrintArtistTotal)
        .unwrap()
}

fn work_of(e: &Env, work: u32) -> Option<WorkRecord> {
    e.storage().persistent().get(&DataKey::PrintWork(work))
}

fn check_price(price: i128) -> Result<(), Error> {
    if price <= 0 || price > HIGHEST_PRICE {
        return Err(Error::PriceOutOfRange);
    }
    Ok(())
}

/// What a resale moves to the artist and to the seller.
///
/// The artist's part is rounded down and the seller gets everything else, so no
/// unit is lost. An artist who sells is paid once, the whole price. An artist
/// who buys keeps the part, and the seller gets the same rest as from anyone.
fn shares(rules: &Rules, buyer: &Address, seller: &Address, price: i128) -> (i128, i128) {
    if *seller == rules.artist {
        return (0, price);
    }
    let part = price * i128::from(rules.artist_percent) / 100;
    if *buyer == rules.artist {
        (0, price - part)
    } else {
        (part, price - part)
    }
}

/// A sold print: its work's record and its place in that record's lists.
struct Found {
    work: u32,
    place: u32,
    record: WorkRecord,
}

impl Found {
    fn holder(&self) -> Address {
        self.record.holders.get_unchecked(self.place)
    }
    fn price(&self) -> i128 {
        self.record.prices.get_unchecked(self.place)
    }
}

fn find(e: &Env, print: u32) -> Result<Found, Error> {
    let (work, copy) = (print / NUMBER_STEP, print % NUMBER_STEP);
    let record = work_of(e, work).ok_or(Error::NoSuchPrint)?;
    if copy == 0 || copy > record.sold {
        return Err(Error::NoSuchPrint);
    }
    Ok(Found {
        work,
        place: copy - 1,
        record,
    })
}

fn held_by(e: &Env, wallet: &Address, print: u32) -> Result<Found, Error> {
    let found = find(e, print)?;
    if found.holder() != *wallet {
        return Err(Error::NotYourPrint);
    }
    Ok(found)
}

/// The only way a sold print gets another holder. Its offer ends with the move.
fn hand_over(e: &Env, found: Found, to: &Address) {
    let Found {
        work,
        place,
        mut record,
    } = found;
    record.holders.set(place, to.clone());
    record.prices.set(place, 0);
    keep_work(e, work, &record);
}

/// Where a page of a list starts: 0 means from the highest number.
fn below(before: u32) -> u32 {
    if before == 0 {
        u32::MAX
    } else {
        before
    }
}

/// The sold prints that `wanted` picks. It reads at most every work once, so it needs no second record of who holds what.
fn list(e: &Env, before: u32, most: u32, wanted: impl Fn(&WorkRecord, u32) -> bool) -> Vec<Print> {
    let below = below(before);
    let most = most.min(MOST_LISTED);
    let mut listed = Vec::new(e);
    for work in (1..=work_count(e).min(below / NUMBER_STEP)).rev() {
        let record = work_of(e, work).unwrap();
        for place in (0..record.sold).rev() {
            if listed.len() == most {
                return listed;
            }
            if work * NUMBER_STEP + place + 1 < below && wanted(&record, place) {
                listed.push_back(print_at(&record, work, place));
            }
        }
    }
    listed
}

fn print_at(record: &WorkRecord, work: u32, place: u32) -> Print {
    let copy = place + 1;
    Print {
        number: work * NUMBER_STEP + copy,
        work,
        copy,
        copies: record.holders.len(),
        title: record.title.clone(),
        design: record.design,
        holder: record.holders.get_unchecked(place),
        price: record.prices.get_unchecked(place),
    }
}

/// Writes a work's record and tops up its life.
fn keep_work(e: &Env, work: u32, record: &WorkRecord) {
    let name = DataKey::PrintWork(work);
    e.storage().persistent().set(&name, record);
    e.storage()
        .persistent()
        .extend_ttl(&name, RECORD_TOP_UP_BELOW, RECORD_KEEP);
}

fn keep_contract_alive(e: &Env) {
    e.storage()
        .instance()
        .extend_ttl(CONTRACT_TOP_UP_BELOW, CONTRACT_KEEP);
}
