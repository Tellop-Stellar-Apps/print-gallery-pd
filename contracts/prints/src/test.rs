//! The gallery against the test money's real contract (the Stellar Asset
//! Contract that the SDK registers), never a stand-in for it.
extern crate std;

use std::{rc::Rc, vec, vec::Vec as List};

use super::*;
use soroban_sdk::{
    testutils::{
        storage::Persistent as _, Address as _, AuthorizedFunction, AuthorizedInvocation,
        Deployer as _, EnvTestConfig, Events as _, Ledger as _, MockAuth, MockAuthInvoke,
    },
    token::StellarAssetClient,
    xdr::{self, WriteXdr as _},
    Event as _, IntoVal, InvokeError, Symbol, TryFromVal, Val,
};

const XLM: i128 = 10_000_000;
const PERCENT: u32 = 10;
/// The test network's own numbers on 2026-12-24.
const NOW: u64 = 1_798_100_000;
const LEDGER: u32 = 6_415_122;

/// The money's own refusal for a wallet that has too little.
const MONEY_NOT_ENOUGH: u32 = 10;
/// The money's own refusal for a payment too small to open the wallet it goes to.
const MONEY_WALLET_NOT_OPEN: u32 = 14;

/// A list with no number in it.
const NONE: [u32; 0] = [];

/// A test environment with the test network's clock and lives, that writes no snapshot files.
fn new_env() -> Env {
    let e = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    e.ledger().with_mut(|ledger| {
        ledger.timestamp = NOW;
        ledger.sequence_number = LEDGER;
        ledger.max_entry_ttl = 180 * DAY;
        ledger.min_persistent_entry_ttl = 7 * DAY;
        ledger.min_temp_entry_ttl = DAY;
        ledger.base_reserve = 5_000_000;
    });
    e
}

struct Gallery {
    e: Env,
    prints: PrintGalleryClient<'static>,
    money: TokenClient<'static>,
    artist: Address,
}

fn publish(e: Env, artist: Address, money: &Address, percent: u32) -> Gallery {
    let name = String::from_str(&e, "White Wall");
    let values = PrintGalleryArgs::__constructor(&artist, money, &name, &percent);
    Gallery {
        prints: PrintGalleryClient::new(&e, &e.register(PrintGallery, values)),
        money: TokenClient::new(&e, money),
        e,
        artist,
    }
}

/// A published gallery, then every signature mocked. The contract is registered
/// first: a constructor that asked for a signature fails here, as at publish.
fn gallery_with(percent: u32) -> Gallery {
    let e = new_env();
    let artist = Address::generate(&e);
    let money = e
        .register_stellar_asset_contract_v2(Address::generate(&e))
        .address();
    let gallery = publish(e, artist, &money, percent);
    gallery.e.mock_all_auths();
    gallery
}

fn gallery() -> Gallery {
    gallery_with(PERCENT)
}

impl Gallery {
    /// A new wallet with this much test money.
    fn wallet(&self, amount: i128) -> Address {
        let wallet = Address::generate(&self.e);
        self.fund(&wallet, amount);
        wallet
    }
    fn fund(&self, wallet: &Address, amount: i128) {
        StellarAssetClient::new(&self.e, &self.money.address).mint(wallet, &amount);
    }
    fn text(&self, words: &str) -> String {
        String::from_str(&self.e, words)
    }
    fn make(&self, price: i128, copies: u32) -> u32 {
        self.prints
            .make_work(&self.text("Low tide"), &7, &price, &copies)
    }
    fn at(&self, print: u32) -> Print {
        self.prints.print(&print).unwrap()
    }
    fn balance(&self, wallet: &Address) -> i128 {
        self.money.balance(wallet)
    }
    fn total(&self) -> i128 {
        self.prints.overview().artist_total
    }
    /// A holder with print 101 on offer at `price`, and nothing else.
    fn offered(&self, price: i128) -> Address {
        let holder = self.wallet(XLM);
        self.make(XLM, 3);
        self.prints.buy_new(&holder, &1);
        self.prints.offer(&holder, &101, &price);
        holder
    }
    fn try_buy(&self, buyer: &Address, print: u32, seller: &Address, price: i128) -> Answer {
        refused(self.prints.try_buy(buyer, &print, seller, &price))
    }
    /// Everything a refused call must leave as it was.
    fn all_of(&self, wallets: &[&Address]) -> (List<Print>, List<Work>, i128, List<i128>) {
        let held_here = [&self.artist, &self.prints.address];
        let held = wallets.iter().chain(&held_here);
        (
            all_pages(|before| self.prints.offers(&before, &20))
                .into_iter()
                .chain((101..=103).filter_map(|number| self.prints.print(&number)))
                .collect(),
            self.prints.works(&0, &20).iter().collect(),
            self.total(),
            held.map(|wallet| self.balance(wallet)).collect(),
        )
    }
}

/// Every page of a list, one after another, as a page of the app reads them.
fn all_pages(page: impl Fn(u32) -> Vec<Print>) -> List<Print> {
    let mut all = List::new();
    let mut before = 0;
    loop {
        let prints = page(before);
        let Some(last) = prints.last() else {
            return all;
        };
        // A page that starts where it started before would never end.
        assert!(before == 0 || last.number < before);
        all.extend(prints.iter());
        before = last.number;
    }
}

fn numbers(prints: Vec<Print>) -> List<u32> {
    prints.iter().map(|print| print.number).collect()
}

/// Why a call was refused.
#[derive(Clone, Debug, Eq, PartialEq)]
enum Refused {
    /// By the gallery, with its own number.
    Gallery(Error),
    /// By the money's contract, with that contract's number.
    Money(u32),
    /// By the network: somebody did not sign, or signed something else.
    NotSigned,
}

type Answer = Result<(), Refused>;

fn refused<T: core::fmt::Debug, C: core::fmt::Debug>(
    answer: Result<Result<T, C>, Result<Error, InvokeError>>,
) -> Answer {
    match answer {
        Ok(_) => Ok(()),
        Err(Ok(error)) => Err(Refused::Gallery(error)),
        Err(Err(InvokeError::Contract(number))) => Err(Refused::Money(number)),
        Err(Err(InvokeError::Abort)) => Err(Refused::NotSigned),
    }
}

fn no(error: Error) -> Answer {
    Err(Refused::Gallery(error))
}

// ---- The ordinary path ----

#[test]
fn a_new_print_is_paid_to_the_artist_and_numbered_in_its_work() {
    let g = gallery();
    let (ada, bo) = (g.wallet(100 * XLM), g.wallet(100 * XLM));
    assert_eq!(g.make(40 * XLM, 20), 1);
    assert_eq!(g.make(5 * XLM, 1), 2);
    assert_eq!(g.prints.buy_new(&ada, &1), 101);
    assert_eq!(g.prints.buy_new(&bo, &1), 102);
    assert_eq!(g.prints.buy_new(&ada, &2), 201);

    assert_eq!(g.balance(&ada), 55 * XLM);
    assert_eq!(g.balance(&bo), 60 * XLM);
    assert_eq!(g.balance(&g.artist), 85 * XLM);
    assert_eq!(g.balance(&g.prints.address), 0);
    // The total is for resales only.
    assert_eq!(g.total(), 0);
    assert_eq!(
        g.at(102),
        Print {
            number: 102,
            work: 1,
            copy: 2,
            copies: 20,
            title: g.text("Low tide"),
            design: 7,
            holder: bo,
            price: 0,
        }
    );
    let sold: List<_> = g.prints.works(&0, &20).iter().map(|w| w.sold).collect();
    assert_eq!(sold, vec![1, 2]);
}

#[test]
fn a_resale_pays_the_artist_and_the_seller_and_moves_the_print_in_one_call() {
    let g = gallery();
    let ada = g.offered(40 * XLM);
    let bo = g.wallet(50 * XLM);
    let artist_before = g.balance(&g.artist);
    assert_eq!(g.at(101).price, 40 * XLM);

    g.prints.buy(&bo, &101, &ada, &(40 * XLM));

    assert_eq!(g.balance(&bo), 10 * XLM);
    assert_eq!(g.balance(&g.artist), artist_before + 4 * XLM);
    assert_eq!(g.balance(&ada), 36 * XLM);
    assert_eq!(g.balance(&g.prints.address), 0);
    assert_eq!(g.total(), 4 * XLM);
    // The offer ended with the move.
    assert_eq!((g.at(101).holder, g.at(101).price), (bo.clone(), 0));
    assert_eq!(numbers(g.prints.offers(&0, &20)), NONE);
    assert_eq!(numbers(g.prints.prints_of(&bo, &0, &20)), vec![101]);
    assert_eq!(numbers(g.prints.prints_of(&ada, &0, &20)), NONE);

    // The same call again pays nobody: the print is already the buyer's.
    let after = g.all_of(&[&ada, &bo]);
    assert_eq!(g.try_buy(&bo, 101, &ada, 40 * XLM), no(Error::AlreadyYours));
    assert_eq!(g.all_of(&[&ada, &bo]), after);
}

#[test]
fn a_gift_moves_the_print_and_no_money_and_ends_its_offer() {
    let g = gallery();
    let ada = g.offered(40 * XLM);
    let (bo, cem) = (g.wallet(50 * XLM), g.wallet(50 * XLM));
    let money = |g: &Gallery| [&ada, &bo, &g.artist].map(|wallet| g.balance(wallet));
    let before = money(&g);
    g.prints.give(&ada, &bo, &101);
    assert_eq!(money(&g), before);
    assert_eq!((g.at(101).holder, g.at(101).price), (bo.clone(), 0));
    // Nobody can still use the offer that the giver had made.
    for seller in [&ada, &bo] {
        assert_eq!(
            g.try_buy(&cem, 101, seller, 40 * XLM),
            no(Error::NotForSale)
        );
    }
    assert_eq!(
        refused(g.prints.try_give(&bo, &bo, &101)),
        no(Error::AlreadyYours)
    );
    // The artist may get one as a gift too.
    g.prints.give(&bo, &g.artist, &101);
    assert_eq!(g.at(101).holder, g.artist);
}

#[test]
fn an_offer_changes_its_price_and_is_taken_down() {
    let g = gallery();
    let ada = g.offered(40 * XLM);
    let bo = g.wallet(100 * XLM);
    g.prints.offer(&ada, &101, &(60 * XLM));
    assert_eq!(g.at(101).price, 60 * XLM);
    g.prints.take_down(&ada, &101);
    assert_eq!(g.at(101).price, 0);
    assert_eq!(g.try_buy(&bo, 101, &ada, 60 * XLM), no(Error::NotForSale));
    assert_eq!(
        refused(g.prints.try_take_down(&ada, &101)),
        no(Error::NotForSale)
    );
}

// ---- The artist's part ----

#[test]
fn every_unit_a_buyer_pays_reaches_the_artist_or_the_seller() {
    // Percent, price, the artist's part: rounded down, and the seller gets the rest.
    let sales = [
        (0, 1, 0),
        (0, HIGHEST_PRICE, 0),
        (1, 99, 0),
        (1, 100, 1),
        (10, 1, 0),
        (10, 9, 0),
        (10, 10, 1),
        (10, 19, 1),
        (10, 40 * XLM, 4 * XLM),
        (25, 1, 0),
        (25, 3, 0),
        (25, 4, 1),
        (25, 7, 1),
        (25, HIGHEST_PRICE, HIGHEST_PRICE / 4),
    ];
    for (percent, price, part) in sales {
        let g = gallery_with(percent);
        let ada = g.offered(price);
        let bo = g.wallet(price);
        let artist_before = g.balance(&g.artist);
        g.prints.buy(&bo, &101, &ada, &price);
        assert_eq!(g.balance(&bo), 0);
        assert_eq!(g.balance(&g.artist) - artist_before, part);
        assert_eq!(g.balance(&ada), price - part);
        assert_eq!(g.balance(&g.prints.address), 0);
        assert_eq!(g.total(), part);
    }
}

#[test]
fn an_artist_who_buys_back_keeps_the_part_and_the_seller_gets_the_usual_rest() {
    let g = gallery();
    let ada = g.offered(40 * XLM);
    // Exactly the seller's rest is enough.
    let had = g.balance(&g.artist);
    g.fund(&g.artist, 36 * XLM - had);
    g.prints.buy(&g.artist, &101, &ada, &(40 * XLM));
    assert_eq!(g.balance(&g.artist), 0);
    assert_eq!(g.balance(&ada), 36 * XLM);
    assert_eq!(g.at(101).holder, g.artist);
    // Nobody else's money came in, so nothing is counted as earned.
    assert_eq!(g.total(), 0);
}

#[test]
fn an_artist_who_sells_gets_the_whole_price_as_the_seller() {
    let g = gallery();
    let ada = g.offered(40 * XLM);
    let bo = g.wallet(50 * XLM);
    g.prints.give(&ada, &g.artist, &101);
    g.prints.offer(&g.artist, &101, &(50 * XLM));
    let before = g.balance(&g.artist);
    g.prints.buy(&bo, &101, &g.artist, &(50 * XLM));
    assert_eq!(g.balance(&g.artist), before + 50 * XLM);
    assert_eq!(g.balance(&bo), 0);
    assert_eq!(g.total(), 0);
}

// ---- Who signs ----

/// What one wallet signs: the gallery's call, and inside it each payment.
fn signed(
    g: &Gallery,
    call: &str,
    args: Vec<Val>,
    pays: &[(&Address, i128)],
) -> AuthorizedInvocation {
    let from: Address = args.get_unchecked(0).into_val(&g.e);
    let pay = |(to, amount): &(&Address, i128)| AuthorizedInvocation {
        function: AuthorizedFunction::Contract((
            g.money.address.clone(),
            Symbol::new(&g.e, "transfer"),
            (&from, *to, amount).into_val(&g.e),
        )),
        sub_invocations: vec![],
    };
    AuthorizedInvocation {
        function: AuthorizedFunction::Contract((
            g.prints.address.clone(),
            Symbol::new(&g.e, call),
            args,
        )),
        sub_invocations: pays.iter().map(pay).collect(),
    }
}

#[test]
fn a_buyer_signs_exactly_who_is_paid_what_and_nobody_else_signs() {
    let g = gallery();
    let (ada, bo) = (g.wallet(100 * XLM), g.wallet(100 * XLM));
    let e = &g.e;
    g.make(XLM, 9);
    g.prints.buy_new(&ada, &1);
    let new = signed(
        &g,
        "buy_new",
        (&ada, 1_u32).into_val(e),
        &[(&g.artist, XLM)],
    );
    assert_eq!(e.auths(), vec![(ada.clone(), new)]);

    // Buyer, seller, price, and the payments that the buyer signs for.
    let sale = |buyer: &Address, seller: &Address, price: i128, pays: &[(&Address, i128)]| {
        g.prints.offer(seller, &101, &price);
        g.prints.buy(buyer, &101, seller, &price);
        let args = (buyer, 101_u32, seller, price).into_val(e);
        assert_eq!(
            e.auths(),
            vec![(buyer.clone(), signed(&g, "buy", args, pays))]
        );
    };
    sale(&bo, &ada, 40, &[(&g.artist, 4), (&ada, 36)]);
    // A part that rounds to 0 is no payment at all.
    sale(&ada, &bo, 9, &[(&bo, 9)]);
    // The artist buys, then sells: one payment each time, never one to oneself.
    sale(&g.artist, &ada, 40, &[(&ada, 36)]);
    sale(&bo, &g.artist, 40, &[(&g.artist, 40)]);
}

#[test]
fn nobody_acts_for_another_wallet() {
    let g = gallery();
    let ada = g.offered(XLM);
    let mallory = g.wallet(100 * XLM);
    let bo = g.wallet(100 * XLM);
    let e = &g.e;
    let title = g.text("Forged");
    let before = g.all_of(&[&ada, &bo, &mallory]);
    let calls: [(&str, Vec<Val>); 6] = [
        ("make_work", (&title, 1_u32, XLM, 1_u32).into_val(e)),
        ("buy_new", (&bo, 1_u32).into_val(e)),
        ("offer", (&ada, 101_u32, 1_i128).into_val(e)),
        ("take_down", (&ada, 101_u32).into_val(e)),
        ("buy", (&bo, 101_u32, &ada, XLM).into_val(e)),
        ("give", (&ada, &mallory, 101_u32).into_val(e)),
    ];
    for (call, args) in calls {
        let attempt = || {
            let name = Symbol::new(e, call);
            refused(e.try_invoke_contract::<Val, Error>(&g.prints.address, &name, args.clone()))
        };
        e.set_auths(&[]);
        assert_eq!(attempt(), Err(Refused::NotSigned), "{call}, nobody signed");
        // Mallory signs the very same call, and the payments in it.
        e.mock_auths(&[MockAuth {
            address: &mallory,
            invoke: &MockAuthInvoke {
                contract: &g.prints.address,
                fn_name: call,
                args: args.clone(),
                sub_invokes: &[],
            },
        }]);
        assert_eq!(attempt(), Err(Refused::NotSigned), "{call}, another signed");
    }
    assert_eq!(g.all_of(&[&ada, &bo, &mallory]), before);
}

/// A signed call without its payment is not enough: the money asks for its own part of the signature.
#[test]
fn the_payments_are_part_of_what_the_buyer_signs() {
    let g = gallery();
    let ada = g.offered(XLM);
    let bo = g.wallet(100 * XLM);
    let before = g.all_of(&[&ada, &bo]);
    g.e.mock_auths(&[MockAuth {
        address: &bo,
        invoke: &MockAuthInvoke {
            contract: &g.prints.address,
            fn_name: "buy",
            args: (&bo, 101_u32, &ada, XLM).into_val(&g.e),
            sub_invokes: &[],
        },
    }]);
    assert_eq!(g.try_buy(&bo, 101, &ada, XLM), Err(Refused::NotSigned));
    assert_eq!(g.all_of(&[&ada, &bo]), before);
}

// ---- Each refusal, and each limit exactly on it and one to each side ----

#[test]
fn a_buyer_never_pays_another_price_or_another_seller_than_the_one_named() {
    let g = gallery();
    let ada = g.offered(40 * XLM);
    let (bo, cem) = (g.wallet(100 * XLM), g.wallet(100 * XLM));
    let before = g.all_of(&[&ada, &bo, &cem]);
    for price in [40 * XLM - 1, 40 * XLM + 1, 0, -1, i128::MAX] {
        assert_eq!(g.try_buy(&bo, 101, &ada, price), no(Error::OfferChanged));
    }
    assert_eq!(g.try_buy(&bo, 101, &cem, 40 * XLM), no(Error::OfferChanged));
    assert_eq!(g.all_of(&[&ada, &bo, &cem]), before);
}

#[test]
fn the_holder_and_the_artist_do_not_buy_what_is_already_theirs() {
    let g = gallery();
    let ada = g.offered(XLM);
    g.fund(&ada, 100 * XLM);
    g.fund(&g.artist, 100 * XLM);
    let before = g.all_of(&[&ada]);
    assert_eq!(g.try_buy(&ada, 101, &ada, XLM), no(Error::AlreadyYours));
    assert_eq!(
        refused(g.prints.try_buy_new(&g.artist, &1)),
        no(Error::AlreadyYours)
    );
    assert_eq!(g.all_of(&[&ada]), before);
}

#[test]
fn only_the_holder_offers_takes_down_or_gives() {
    let g = gallery();
    let ada = g.offered(XLM);
    let bo = g.wallet(XLM);
    let before = g.all_of(&[&ada, &bo]);
    for other in [&bo, &g.artist] {
        assert_eq!(
            refused(g.prints.try_offer(other, &101, &5)),
            no(Error::NotYourPrint)
        );
        assert_eq!(
            refused(g.prints.try_take_down(other, &101)),
            no(Error::NotYourPrint)
        );
        assert_eq!(
            refused(g.prints.try_give(other, &bo, &101)),
            no(Error::NotYourPrint)
        );
    }
    assert_eq!(g.all_of(&[&ada, &bo]), before);
}

#[test]
fn an_unsold_or_unknown_print_is_no_print() {
    let g = gallery();
    let ada = g.offered(XLM);
    for print in [0, 1, 99, 100, 102, 103, 104, 199, 200, 201, u32::MAX] {
        assert_eq!(g.prints.print(&print), None);
        let answers = [
            refused(g.prints.try_offer(&ada, &print, &5)),
            // The unsold copies are the artist's, yet no print to give or sell.
            refused(g.prints.try_offer(&g.artist, &print, &5)),
            refused(g.prints.try_take_down(&ada, &print)),
            refused(g.prints.try_give(&g.artist, &ada, &print)),
            g.try_buy(&g.wallet(XLM), print, &ada, XLM),
        ];
        for answer in answers {
            assert_eq!(answer, no(Error::NoSuchPrint), "{print}");
        }
    }
    for work in [0, 2, u32::MAX] {
        assert_eq!(
            refused(g.prints.try_buy_new(&ada, &work)),
            no(Error::NoSuchWork)
        );
    }
}

#[test]
fn the_last_copy_and_none_after_it() {
    let g = gallery();
    let ada = g.wallet(200 * XLM);
    let work = g.make(XLM, 50);
    for copy in 1..=50 {
        assert_eq!(g.prints.buy_new(&ada, &work), 100 + copy);
    }
    assert_eq!(
        refused(g.prints.try_buy_new(&ada, &work)),
        no(Error::SoldOut)
    );
    assert_eq!(g.balance(&ada), 150 * XLM);
    let one = g.make(XLM, 1);
    g.prints.buy_new(&ada, &one);
    assert_eq!(
        refused(g.prints.try_buy_new(&ada, &one)),
        no(Error::SoldOut)
    );
}

#[test]
fn a_work_and_an_offer_keep_to_their_limits() {
    let g = gallery();
    let make = |title: &str, price: i128, copies: u32| {
        refused(
            g.prints
                .try_make_work(&g.text(title), &u32::MAX, &price, &copies),
        )
    };
    for title in ["", &"x".repeat(61)] {
        assert_eq!(make(title, 1, 1), no(Error::TitleOutOfRange));
    }
    for price in [i128::MIN, -1, 0, HIGHEST_PRICE + 1, i128::MAX] {
        assert_eq!(make("x", price, 1), no(Error::PriceOutOfRange));
    }
    for copies in [0, 51, u32::MAX] {
        assert_eq!(make("x", 1, copies), no(Error::CopiesOutOfRange));
    }
    assert_eq!(g.prints.overview().work_count, 0);
    assert_eq!(make("x", 1, 1), Ok(()));
    assert_eq!(make(&"x".repeat(60), HIGHEST_PRICE, 50), Ok(()));

    let ada = g.wallet(1);
    let print = g.prints.buy_new(&ada, &1);
    for price in [i128::MIN, -1, 0, HIGHEST_PRICE + 1, i128::MAX] {
        assert_eq!(
            refused(g.prints.try_offer(&ada, &print, &price)),
            no(Error::PriceOutOfRange)
        );
    }
    for price in [1, HIGHEST_PRICE] {
        g.prints.offer(&ada, &print, &price);
        assert_eq!(g.at(print).price, price);
    }
}

#[test]
fn the_gallery_has_room_for_forty_works() {
    let g = gallery();
    for number in 1..=40 {
        assert_eq!(g.make(XLM, 1), number);
    }
    let title = g.text("One more");
    assert_eq!(
        refused(g.prints.try_make_work(&title, &1, &XLM, &1)),
        no(Error::GalleryFull)
    );
    assert_eq!(g.prints.overview().work_count, 40);
}

#[test]
fn a_sale_the_wallet_cannot_pay_changes_nothing() {
    let g = gallery();
    let ada = g.offered(40 * XLM);
    let not_enough = Err(Refused::Money(MONEY_NOT_ENOUGH));
    // Not enough for the artist's part, only for that part, and one unit too little for the rest.
    for has in [0, 4 * XLM - 1, 4 * XLM, 40 * XLM - 1] {
        let bo = g.wallet(has);
        let before = g.all_of(&[&ada, &bo]);
        assert_eq!(g.try_buy(&bo, 101, &ada, 40 * XLM), not_enough);
        assert_eq!(g.all_of(&[&ada, &bo]), before);
    }
    let bo = g.wallet(XLM - 1);
    let before = g.all_of(&[&ada, &bo]);
    assert_eq!(refused(g.prints.try_buy_new(&bo, &1)), not_enough);
    assert_eq!(g.all_of(&[&ada, &bo]), before);
}

// ---- As on the test network: native test XLM, `G...` wallets, a trial run and then the real one ----

const ARTIST: u8 = 1;
const ADA: u8 = 2;
const BO: u8 = 3;
const CEM: u8 = 4;

/// Two galleries made in this way are the same to the last address, so one can be the other's trial run.
fn real_gallery() -> Gallery {
    let e = new_env();
    let create = xdr::HostFunction::CreateContract(xdr::CreateContractArgs {
        contract_id_preimage: xdr::ContractIdPreimage::Asset(xdr::Asset::Native),
        executable: xdr::ContractExecutable::StellarAsset,
    });
    let money = e.host().invoke_function(create).unwrap();
    let money = Address::try_from_val(&e, &Val::try_from_val(&e, &money).unwrap()).unwrap();
    for wallet in [ARTIST, ADA, BO, CEM] {
        open_account(&e, wallet, 100 * XLM);
    }
    let artist = account(&e, ARTIST);
    let g = publish(e, artist, &money, PERCENT);
    g.e.mock_all_auths();
    g.as_sender(ARTIST, |_| g.make(10 * XLM, 20));
    g
}

fn account_id(fill: u8) -> xdr::AccountId {
    let key = xdr::Uint256([fill; 32]);
    xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(key))
}

fn account(e: &Env, fill: u8) -> Address {
    let address = xdr::ScVal::Address(xdr::ScAddress::Account(account_id(fill)));
    Address::try_from_val(e, &address).unwrap()
}

/// Puts a funded wallet on the network, with this much native test money.
fn open_account(e: &Env, fill: u8, balance: i128) {
    let entry = xdr::LedgerEntry {
        last_modified_ledger_seq: 0,
        data: xdr::LedgerEntryData::Account(xdr::AccountEntry {
            account_id: account_id(fill),
            balance: balance as i64,
            seq_num: xdr::SequenceNumber(0),
            num_sub_entries: 0,
            inflation_dest: None,
            flags: 0,
            home_domain: Default::default(),
            thresholds: xdr::Thresholds([1, 0, 0, 0]),
            signers: Default::default(),
            ext: xdr::AccountEntryExt::V0,
        }),
        ext: xdr::LedgerEntryExt::V0,
    };
    let at = xdr::LedgerKey::Account(xdr::LedgerKeyAccount {
        account_id: account_id(fill),
    });
    e.host()
        .add_ledger_entry(&Rc::new(at), &Rc::new(entry), None)
        .unwrap();
}

impl Gallery {
    /// The wallet `fill` sends the call.
    fn as_sender<T>(&self, fill: u8, call: impl FnOnce(&Address) -> T) -> T {
        self.e.host().set_source_account(account_id(fill)).unwrap();
        call(&account(&self.e, fill))
    }
    /// Ada buys print 101 and offers it at `price`.
    fn ada_offers(&self, price: i128) {
        self.as_sender(ADA, |ada| {
            self.prints.buy_new(ada, &1);
            self.prints.offer(ada, &101, &price);
        });
    }
}

/// What the network's trial run of `call` writes down for its sender to agree to.
fn trial(g: &Gallery, sender: u8, call: impl FnOnce(&Address)) -> xdr::SorobanAuthorizationEntry {
    g.e.mock_all_auths();
    g.as_sender(sender, call);
    let asked = g.e.host().get_recorded_auth_payloads().unwrap();
    assert_eq!(asked.len(), 1);
    // No address: the network's way to say "the one who sends the call". So one wallet's approval is enough.
    assert_eq!(asked[0].address, None);
    xdr::SorobanAuthorizationEntry {
        credentials: xdr::SorobanCredentials::SourceAccount,
        root_invocation: asked[0].invocation.clone(),
    }
}

/// Some ledgers after the trial run, with exactly what the sender agreed to and nothing else.
fn later<T>(
    g: &Gallery,
    sender: u8,
    agreed: xdr::SorobanAuthorizationEntry,
    call: impl FnOnce(&Address) -> T,
) -> T {
    g.e.ledger().with_mut(|ledger| {
        ledger.sequence_number += 20;
        ledger.timestamp += 100;
    });
    g.as_sender(sender, |wallet| {
        g.e.set_auths(&[agreed]);
        call(wallet)
    })
}

#[test]
fn what_the_trial_run_asked_for_carries_each_sale_some_ledgers_later() {
    let tried = real_gallery();
    let agreed = trial(&tried, BO, |bo| {
        tried.prints.buy_new(bo, &1);
    });
    let g = real_gallery();
    later(&g, BO, agreed, |bo| g.prints.buy_new(bo, &1));
    assert_eq!(g.balance(&account(&g.e, BO)), 90 * XLM);
    assert_eq!(g.balance(&g.artist), 110 * XLM);

    let (tried, g) = (real_gallery(), real_gallery());
    for gallery in [&tried, &g] {
        gallery.ada_offers(40 * XLM);
    }
    let ada = account(&tried.e, ADA);
    let agreed = trial(&tried, BO, |bo| {
        tried.prints.buy(bo, &101, &ada, &(40 * XLM));
    });
    let ada = account(&g.e, ADA);
    later(&g, BO, agreed, |bo| {
        g.prints.buy(bo, &101, &ada, &(40 * XLM))
    });
    assert_eq!(g.balance(&account(&g.e, BO)), 60 * XLM);
    assert_eq!(g.balance(&ada), 126 * XLM);
    assert_eq!(g.balance(&g.artist), 114 * XLM);
}

/// Everything that can happen to an offer while the buyer's wallet is open.
#[test]
fn an_offer_that_changes_after_the_trial_run_sells_nothing() {
    type Meanwhile = fn(&Gallery, &Address, &Address);
    let changes: [(&str, Meanwhile, Error); 6] = [
        (
            "the price went up",
            |g, ada, _| g.prints.offer(ada, &101, &(41 * XLM)),
            Error::OfferChanged,
        ),
        (
            "the price went down",
            |g, ada, _| g.prints.offer(ada, &101, &(39 * XLM)),
            Error::OfferChanged,
        ),
        (
            "a new holder asks the same price",
            |g, ada, cem| {
                g.prints.give(ada, cem, &101);
                g.as_sender(CEM, |cem| g.prints.offer(cem, &101, &(40 * XLM)));
            },
            Error::OfferChanged,
        ),
        (
            "somebody else bought it first",
            |g, ada, _| {
                g.as_sender(CEM, |cem| g.prints.buy(cem, &101, ada, &(40 * XLM)));
            },
            Error::NotForSale,
        ),
        (
            "it was taken down",
            |g, ada, _| g.prints.take_down(ada, &101),
            Error::NotForSale,
        ),
        (
            "it was given to the buyer",
            |g, ada, _| g.prints.give(ada, &account(&g.e, BO), &101),
            Error::AlreadyYours,
        ),
    ];
    for (what, meanwhile, error) in changes {
        let (tried, g) = (real_gallery(), real_gallery());
        for gallery in [&tried, &g] {
            gallery.ada_offers(40 * XLM);
        }
        let ada = account(&tried.e, ADA);
        let agreed = trial(&tried, BO, |bo| {
            tried.prints.buy(bo, &101, &ada, &(40 * XLM));
        });

        let (ada, cem) = (account(&g.e, ADA), account(&g.e, CEM));
        g.as_sender(ADA, |ada| meanwhile(&g, ada, &cem));
        let before = g.all_of(&[&ada, &cem, &account(&g.e, BO)]);
        let answer = later(&g, BO, agreed, |bo| g.try_buy(bo, 101, &ada, 40 * XLM));
        assert_eq!(answer, no(error), "{what}");
        let after = g.all_of(&[&ada, &cem, &account(&g.e, BO)]);
        assert_eq!(after, before, "{what}");
    }
}

/// Which records a call writes, how long each is then, and how much the network counts for the whole call.
fn written(g: &Gallery, call: impl FnOnce()) -> (List<(xdr::LedgerKey, usize)>, [u32; 4]) {
    let stored = || g.e.host().get_stored_entries().unwrap();
    let before = stored();
    call();
    let used = g.e.cost_estimate().resources();
    let length = |entry: &xdr::LedgerEntry| entry.to_xdr(xdr::Limits::none()).unwrap().len();
    let changed = stored().into_iter().filter(|now| !before.contains(now));
    (
        changed
            .map(|(key, now)| ((*key).clone(), now.map_or(0, |(entry, _)| length(&entry))))
            .collect(),
        [
            used.disk_read_entries,
            used.memory_read_entries,
            used.write_entries,
            used.write_bytes,
        ],
    )
}

/// The network lets a change touch only the records that its trial run named, and write no more bytes than it did.
/// So a sale that lands second must need exactly what its trial run needed when it was still the first.
#[test]
fn a_sale_that_lands_second_needs_the_records_it_named_as_the_first() {
    let buy_new = |g: &Gallery, number: u32| {
        written(g, || {
            assert_eq!(g.as_sender(BO, |bo| g.prints.buy_new(bo, &1)), number);
        })
    };
    let (tried, g) = (real_gallery(), real_gallery());
    let named = buy_new(&tried, 101);
    // The work and the two wallets.
    assert_eq!(named.0.len(), 3);
    g.as_sender(ADA, |ada| g.prints.buy_new(ada, &1));
    g.as_sender(CEM, |cem| g.prints.buy_new(cem, &1));
    assert_eq!(buy_new(&g, 103), named);

    let buy = |g: &Gallery| {
        let ada = account(&g.e, ADA);
        written(g, || {
            g.as_sender(BO, |bo| g.prints.buy(bo, &101, &ada, &(40 * XLM)));
        })
    };
    let (tried, g) = (real_gallery(), real_gallery());
    for gallery in [&tried, &g] {
        gallery.ada_offers(40 * XLM);
    }
    let named = buy(&tried);
    // The gallery with its total, the work and the three wallets.
    assert_eq!(named.0.len(), 5);
    g.as_sender(CEM, |cem| {
        let print = g.prints.buy_new(cem, &1);
        g.prints.offer(cem, &print, &(20 * XLM));
    });
    // Another sale moves the artist's total meanwhile.
    let cem = account(&g.e, CEM);
    g.as_sender(ADA, |ada| g.prints.buy(ada, &102, &cem, &(20 * XLM)));
    assert_eq!(buy(&g), named);
}

/// Of the last copy there is only one: the slower wallet is refused with a number, and keeps its money.
#[test]
fn two_who_buy_the_last_copy_at_the_same_moment() {
    let make_last = || {
        let g = real_gallery();
        g.as_sender(ARTIST, |_| g.make(10 * XLM, 1));
        g
    };
    let tried = make_last();
    let agreed = trial(&tried, BO, |bo| {
        tried.prints.buy_new(bo, &2);
    });
    let g = make_last();
    g.as_sender(ADA, |ada| g.prints.buy_new(ada, &2));
    let answer = later(&g, BO, agreed, |bo| refused(g.prints.try_buy_new(bo, &2)));
    assert_eq!(answer, no(Error::SoldOut));
    assert_eq!(g.balance(&account(&g.e, BO)), 100 * XLM);
}

/// The network keeps 1 test XLM in every wallet, so a price cannot take that one.
#[test]
fn a_real_wallet_needs_one_test_xlm_more_than_the_price() {
    let g = real_gallery();
    g.ada_offers(40 * XLM);
    let ada = account(&g.e, ADA);
    open_account(&g.e, 8, 41 * XLM - 1);
    let answer = g.as_sender(8, |short| g.try_buy(short, 101, &ada, 40 * XLM));
    assert_eq!(answer, Err(Refused::Money(MONEY_NOT_ENOUGH)));
    open_account(&g.e, 9, 41 * XLM);
    g.as_sender(9, |enough| {
        g.prints.buy(enough, &101, &ada, &(40 * XLM));
        assert_eq!(g.balance(enough), XLM);
    });
}

/// A wallet that was closed, or never opened, cannot take a payment below 1 test XLM. Then nobody is paid and the print
/// stays where it was, also when the artist's part had already moved. A larger payment opens the wallet.
#[test]
fn a_wallet_that_is_not_open_gets_a_large_payment_and_stops_a_small_one() {
    let g = real_gallery();
    let (bo, seller) = (account(&g.e, BO), account(&g.e, 8));
    let not_open = Err(Refused::Money(MONEY_WALLET_NOT_OPEN));
    g.as_sender(ADA, |ada| {
        g.prints.buy_new(ada, &1);
        g.prints.give(ada, &seller, &101);
    });
    // One unit less than a price that leaves the seller 1 test XLM, then that price.
    let enough = 11_111_111;
    g.prints.offer(&seller, &101, &(enough - 1));
    let before = [&bo, &g.artist].map(|wallet| g.balance(wallet));
    let answer = g.as_sender(BO, |bo| g.try_buy(bo, 101, &seller, enough - 1));
    assert_eq!(answer, not_open);
    assert_eq!([&bo, &g.artist].map(|wallet| g.balance(wallet)), before);
    assert_eq!((g.at(101).holder, g.total()), (seller.clone(), 0));
    g.prints.offer(&seller, &101, &enough);
    g.as_sender(BO, |bo| g.prints.buy(bo, &101, &seller, &enough));
    assert_eq!((g.balance(&seller), g.at(101).holder), (XLM, bo.clone()));

    // The same for an artist whose wallet is not open.
    let g = publish(g.e.clone(), account(&g.e, 9), &g.money.address, PERCENT);
    g.e.mock_all_auths();
    g.make(XLM - 1, 2);
    g.make(XLM, 2);
    let had = g.balance(&bo);
    let answer = g.as_sender(BO, |bo| refused(g.prints.try_buy_new(bo, &1)));
    assert_eq!(answer, not_open);
    assert_eq!((g.balance(&bo), g.prints.print(&101)), (had, None));
    g.as_sender(BO, |bo| g.prints.buy_new(bo, &2));
    assert_eq!(g.balance(&g.artist), XLM);
}

// ---- Any order of calls ----

/// A small generator of numbers with a fixed seed, so a run is the same every time.
struct Numbers(u64);

impl Numbers {
    fn below(&mut self, most: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % most as u64) as usize
    }
}

/// A separate count of who holds what and who has how much, that knows nothing of the contract's records.
struct Count {
    percent: i128,
    /// Each work's price and copies, then each sold copy's holder and price. Wallet 0 is the artist.
    works: List<(i128, usize, List<(usize, i128)>)>,
    money: List<i128>,
    total: i128,
}

impl Count {
    fn sold(&mut self, print: u32) -> Result<&mut (usize, i128), Refused> {
        let (work, copy) = (print as usize / 100, print as usize % 100);
        let copies = work.checked_sub(1).and_then(|at| self.works.get_mut(at));
        let sold = copies.and_then(|(_, _, sold)| sold.get_mut(copy.wrapping_sub(1)));
        sold.ok_or(Refused::Gallery(Error::NoSuchPrint))
    }
    fn held(&mut self, print: u32, who: usize) -> Result<&mut (usize, i128), Refused> {
        let sold = self.sold(print)?;
        if sold.0 != who {
            return Err(Refused::Gallery(Error::NotYourPrint));
        }
        Ok(sold)
    }
    fn pay(&mut self, from: usize, to: usize, amount: i128) -> Answer {
        if self.money[from] < amount {
            return Err(Refused::Money(MONEY_NOT_ENOUGH));
        }
        self.money[from] -= amount;
        self.money[to] += amount;
        Ok(())
    }
    fn buy_new(&mut self, who: usize, work: usize) -> Answer {
        let (price, copies, sold) = match work.checked_sub(1).and_then(|at| self.works.get(at)) {
            None => return no(Error::NoSuchWork),
            Some((price, copies, sold)) => (*price, *copies, sold.len()),
        };
        if who == 0 {
            return no(Error::AlreadyYours);
        }
        if sold == copies {
            return no(Error::SoldOut);
        }
        self.pay(who, 0, price)?;
        self.works[work - 1].2.push((who, 0));
        Ok(())
    }
    fn buy(&mut self, who: usize, print: u32, seller: usize, price: i128) -> Answer {
        let (holder, asked) = *self.sold(print)?;
        if holder == who {
            return no(Error::AlreadyYours);
        }
        if asked == 0 {
            return no(Error::NotForSale);
        }
        if (holder, asked) != (seller, price) {
            return no(Error::OfferChanged);
        }
        // What the buyer gives, what the artist earns by the rule, what the seller gets.
        let part = if holder == 0 {
            0
        } else {
            price * self.percent / 100
        };
        let gives = if who == 0 { price - part } else { price };
        if self.money[who] < gives {
            return Err(Refused::Money(MONEY_NOT_ENOUGH));
        }
        self.money[who] -= gives;
        self.money[holder] += price - part;
        if who != 0 {
            self.money[0] += part;
            self.total += part;
        }
        *self.sold(print)? = (who, 0);
        Ok(())
    }
    /// The numbers of the prints that `wanted` picks, from the highest.
    fn numbers(&self, wanted: impl Fn(&(usize, i128)) -> bool) -> List<u32> {
        let mut all = List::new();
        for (work, (_, _, sold)) in self.works.iter().enumerate() {
            for (copy, print) in sold.iter().enumerate() {
                if wanted(print) {
                    all.push(((work + 1) * 100 + copy + 1) as u32);
                }
            }
        }
        all.reverse();
        all
    }
}

#[test]
fn no_order_of_calls_loses_money_or_a_print() {
    let mut met = std::collections::BTreeSet::new();
    for (seed, percent) in [(11, 0), (22, 7), (33, 10), (44, 10), (55, 25), (66, 25)] {
        let mut random = Numbers(seed);
        let g = gallery_with(percent);
        let wallets: List<Address> = core::iter::once(g.artist.clone())
            .chain((0..3).map(|_| Address::generate(&g.e)))
            .collect();
        for wallet in &wallets {
            g.fund(wallet, 700);
        }
        let mut count = Count {
            percent: i128::from(percent),
            works: vec![],
            money: vec![700; 4],
            total: 0,
        };
        for step in 0..200 {
            let who = random.below(4);
            let wallet = &wallets[who];
            let print = (random.below(4) * 100 + random.below(8)) as u32;
            let price = random.below(400) as i128;
            let (answer, expected) = match random.below(12) {
                0 if count.works.len() < 3 => {
                    let copies = 1 + random.below(7);
                    g.make(price + 1, copies as u32);
                    count.works.push((price + 1, copies, vec![]));
                    (Ok(()), Ok(()))
                }
                0..=3 => {
                    let work = random.below(4);
                    let answer = g.prints.try_buy_new(wallet, &(work as u32));
                    (refused(answer), count.buy_new(who, work))
                }
                4..=6 => {
                    let expected = count.held(print, who).map(|held| held.1 = price + 1);
                    let answer = g.prints.try_offer(wallet, &print, &(price + 1));
                    (refused(answer), expected)
                }
                7 => {
                    let expected = count.held(print, who).and_then(|held| match held.1 {
                        0 => no(Error::NotForSale),
                        _ => Ok(held.1 = 0),
                    });
                    (refused(g.prints.try_take_down(wallet, &print)), expected)
                }
                8 => {
                    let to = random.below(4);
                    let expected = count.held(print, who).and_then(|held| match to == who {
                        true => no(Error::AlreadyYours),
                        false => Ok(*held = (to, 0)),
                    });
                    let answer = g.prints.try_give(wallet, &wallets[to], &print);
                    (refused(answer), expected)
                }
                _ => {
                    // Mostly the offer as it stands, sometimes one that is out of date.
                    let on_offer = count.numbers(|(_, asked)| *asked > 0);
                    let print = match on_offer.len() {
                        0 => print,
                        offers => on_offer[random.below(offers)],
                    };
                    let (seller, asked) = count.sold(print).map_or((1, 1), |sold| *sold);
                    let named = asked + (random.below(5) == 0) as i128;
                    let answer = g.try_buy(wallet, print, &wallets[seller], named);
                    (answer, count.buy(who, print, seller, named))
                }
            };
            assert_eq!(answer, expected, "seed {seed}, step {step}");
            met.insert(std::format!("{answer:?}"));

            let has: List<i128> = wallets.iter().map(|wallet| g.balance(wallet)).collect();
            assert_eq!(has, count.money, "seed {seed}, step {step}");
            assert_eq!(has.iter().sum::<i128>(), 4 * 700);
            assert_eq!(g.balance(&g.prints.address), 0);
            assert_eq!(g.total(), count.total);
            let pages = |page: &dyn Fn(u32) -> Vec<Print>| -> List<u32> {
                all_pages(page).iter().map(|print| print.number).collect()
            };
            // Pages of 3, so that a page ends in every place.
            for (at, wallet) in wallets.iter().enumerate() {
                let held = pages(&|before| g.prints.prints_of(wallet, &before, &3));
                assert_eq!(held, count.numbers(|(holder, _)| *holder == at));
            }
            let offers = pages(&|before| g.prints.offers(&before, &3));
            assert_eq!(offers, count.numbers(|(_, asked)| *asked > 0));
        }
    }
    // Every answer that a wallet can meet here was met.
    let every = [
        Ok(()),
        no(Error::NoSuchWork),
        no(Error::SoldOut),
        no(Error::NoSuchPrint),
        no(Error::NotYourPrint),
        no(Error::AlreadyYours),
        no(Error::NotForSale),
        no(Error::OfferChanged),
        Err(Refused::Money(MONEY_NOT_ENOUGH)),
    ];
    for answer in every {
        let answer = std::format!("{answer:?}");
        assert!(met.contains(&answer), "{answer} was never met");
    }
}

// ---- Readings and events ----

#[test]
fn the_overview_gives_the_values_and_the_counts() {
    let g = gallery();
    let ada = g.offered(40 * XLM);
    g.make(1, 1);
    g.prints.buy(&g.wallet(40 * XLM), &101, &ada, &(40 * XLM));
    assert_eq!(
        g.prints.overview(),
        Overview {
            artist: g.artist.clone(),
            money_contract: g.money.address.clone(),
            gallery_name: g.text("White Wall"),
            artist_percent: PERCENT,
            work_count: 2,
            artist_total: 4 * XLM,
        }
    );
}

#[test]
fn works_are_listed_newest_first_twenty_at_a_time() {
    let g = gallery();
    assert_eq!(g.prints.works(&0, &20).len(), 0);
    for price in 1..=23 {
        g.make(price, 2);
    }
    let listed = |before: u32, most: u32| -> List<u32> {
        let works = g.prints.works(&before, &most);
        works.iter().map(|work| work.number).collect()
    };
    assert_eq!(listed(0, 20), (4..=23).rev().collect::<List<_>>());
    assert_eq!(listed(0, 21), listed(0, 20));
    assert_eq!(listed(0, u32::MAX), listed(0, 20));
    assert_eq!(listed(0, 19).len(), 19);
    assert_eq!(listed(0, 0), NONE);
    assert_eq!(listed(4, 20), vec![3, 2, 1]);
    assert_eq!(listed(1, 20), NONE);
    assert_eq!(listed(u32::MAX, 1), vec![23]);
    assert_eq!(
        g.prints.works(&3, &1).get_unchecked(0),
        Work {
            number: 2,
            title: g.text("Low tide"),
            design: 7,
            price: 2,
            copies: 2,
            sold: 0,
        }
    );
}

/// The fullest gallery there can be: 40 works, each with 50 sold copies, all of one wallet and all on offer.
#[test]
fn a_full_gallery_is_still_read_in_pages() {
    let g = gallery();
    let ada = Address::generate(&g.e);
    for _ in 1..=MOST_WORKS {
        let work = g.make(XLM, MOST_COPIES);
        g.e.as_contract(&g.prints.address, || {
            let mut record = work_of(&g.e, work).unwrap();
            for place in 0..MOST_COPIES {
                record.holders.set(place, ada.clone());
                record.prices.set(place, HIGHEST_PRICE);
            }
            record.sold = MOST_COPIES;
            keep_work(&g.e, work, &record);
        });
    }
    let top: List<u32> = (4031..=4050).rev().collect();
    let around: List<u32> = (3941..=3950).rev().collect();
    let around: List<u32> = (4001..=4010).rev().chain(around).collect();
    for page in [
        &(|before, most| g.prints.prints_of(&ada, &before, &most)) as &dyn Fn(u32, u32) -> _,
        &|before, most| g.prints.offers(&before, &most),
    ] {
        assert_eq!(numbers(page(0, 20)), top);
        assert_eq!(numbers(page(0, u32::MAX)), top);
        assert_eq!(numbers(page(0, 1)), vec![4050]);
        assert_eq!(numbers(page(0, 0)), NONE);
        assert_eq!(numbers(page(4011, 20)), around);
        // Between two works there are no prints.
        assert_eq!(numbers(page(4000, 1)), vec![3950]);
        assert_eq!(numbers(page(103, 20)), vec![102, 101]);
        assert_eq!(numbers(page(101, 20)), NONE);
        assert_eq!(numbers(page(1, 20)), NONE);
    }
    // A wallet with no print is the longest walk of all. The artist holds none here either.
    let nobody = Address::generate(&g.e);
    assert_eq!(numbers(g.prints.prints_of(&nobody, &0, &20)), NONE);
}

#[test]
fn an_unsold_copy_is_in_nobodys_list() {
    let g = gallery();
    g.make(XLM, 5);
    assert_eq!(numbers(g.prints.prints_of(&g.artist, &0, &20)), NONE);
}

#[test]
fn each_change_is_told_to_those_who_follow_the_contract() {
    let g = gallery();
    let (ada, bo) = (g.wallet(100), g.wallet(100));
    let told = |event: xdr::ContractEvent| {
        let all = g.e.events().all().filter_by_contract(&g.prints.address);
        assert_eq!(all.events(), &[event]);
    };
    let here = &g.prints.address;
    g.make(50, 3);
    let (work, title, print) = (1, g.text("Low tide"), 101);
    told(
        WorkMade {
            work,
            title,
            design: 7,
            price: 50,
            copies: 3,
        }
        .to_xdr(&g.e, here),
    );
    g.prints.buy_new(&ada, &1);
    let (holder, buyer) = (ada.clone(), ada.clone());
    told(
        SoldNew {
            print,
            buyer,
            price: 50,
        }
        .to_xdr(&g.e, here),
    );
    g.prints.offer(&ada, &101, &40);
    told(
        Offered {
            print,
            holder,
            price: 40,
        }
        .to_xdr(&g.e, here),
    );
    g.prints.buy(&bo, &101, &ada, &40);
    told(
        SoldAgain {
            print,
            seller: ada.clone(),
            buyer: bo.clone(),
            price: 40,
            to_artist: 4,
            to_seller: 36,
        }
        .to_xdr(&g.e, here),
    );
    g.prints.offer(&bo, &101, &40);
    g.prints.take_down(&bo, &101);
    let holder = bo.clone();
    told(TakenDown { print, holder }.to_xdr(&g.e, here));
    g.prints.give(&bo, &ada, &101);
    let (from, to) = (bo, ada);
    told(Given { print, from, to }.to_xdr(&g.e, here));
}

// ---- The values it is published with, and its life ----

/// Publishes with these values and answers the contract's own refusal, if any.
fn publish_with(name: &str, percent: u32) -> Option<u32> {
    let answer = std::panic::catch_unwind(|| {
        let e = new_env();
        let (artist, money) = (Address::generate(&e), Address::generate(&e));
        let name = String::from_str(&e, name);
        let values = PrintGalleryArgs::__constructor(&artist, &money, &name, &percent);
        e.register(PrintGallery, values);
    });
    let words = answer.err()?;
    let words = words.downcast_ref::<std::string::String>().unwrap().clone();
    let after = words.split("Error(Contract, #").nth(1).unwrap();
    Some(after.split(')').next().unwrap().parse().unwrap())
}

#[test]
fn each_value_is_checked_when_it_is_published() {
    for (name, percent) in [("G", 0), (&*"x".repeat(40), 25)] {
        assert_eq!(publish_with(name, percent), None);
    }
    for name in ["", &"x".repeat(41)] {
        assert_eq!(
            publish_with(name, 10),
            Some(Error::GalleryNameOutOfRange as u32)
        );
    }
    for percent in [26, 100, u32::MAX] {
        assert_eq!(
            publish_with("G", percent),
            Some(Error::PercentOutOfRange as u32)
        );
    }
}

#[test]
fn no_call_pays_for_weeks_of_the_contracts_life() {
    let g = gallery();
    let ada = g.wallet(100 * XLM);
    let life = || g.e.deployer().get_contract_instance_ttl(&g.prints.address);
    // The publish gave it two weeks, and a call right after it adds no life.
    assert_eq!(life(), PUBLISH_KEEP);
    g.make(1, 9);
    assert_eq!(life(), PUBLISH_KEEP);
    let calls: [&dyn Fn(); 6] = [
        &|| {
            g.make(1, 9);
        },
        &|| {
            g.prints.buy_new(&ada, &1);
        },
        &|| g.prints.offer(&ada, &101, &1),
        &|| g.prints.take_down(&ada, &101),
        &|| g.prints.give(&ada, &g.artist, &101),
        &|| {
            g.prints.offer(&g.artist, &101, &1);
            g.prints.buy(&ada, &101, &g.artist, &1);
        },
    ];
    let mut ends = LEDGER + PUBLISH_KEEP;
    for call in calls {
        // A ledger more than six days left: still nothing added.
        g.e.ledger()
            .set_sequence_number(ends - CONTRACT_TOP_UP_BELOW - 1);
        assert_eq!(life(), CONTRACT_TOP_UP_BELOW + 1);
        g.make(1, 1);
        assert_eq!(life(), CONTRACT_TOP_UP_BELOW + 1);
        // Six days left: back to seven, and no more.
        g.e.ledger()
            .set_sequence_number(ends - CONTRACT_TOP_UP_BELOW);
        call();
        assert_eq!(life(), CONTRACT_KEEP);
        ends = ends - CONTRACT_TOP_UP_BELOW + CONTRACT_KEEP;
    }
}

#[test]
fn a_work_lives_thirty_days_from_its_last_change() {
    let g = gallery();
    let ada = g.wallet(100 * XLM);
    g.make(1, 9);
    let life = || {
        g.e.as_contract(&g.prints.address, || {
            let name = DataKey::PrintWork(1);
            g.e.storage().persistent().get_ttl(&name)
        })
    };
    assert_eq!(life(), RECORD_KEEP);
    g.e.ledger().set_sequence_number(LEDGER + DAY - 1);
    g.prints.buy_new(&ada, &1);
    assert_eq!(life(), RECORD_TOP_UP_BELOW + 1);
    g.e.ledger().set_sequence_number(LEDGER + DAY);
    g.prints.buy_new(&ada, &1);
    assert_eq!(life(), RECORD_KEEP);
}
